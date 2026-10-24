import { AudioByteStream, shortuuid, tts, type APIConnectOptions } from '@livekit/agents';
import { speechPieces } from '@dealership/ai';

/** Groq Orpheus: 16-bit mono PCM at 24 kHz, in a WAV container. */
export const ORPHEUS_SAMPLE_RATE = 24_000;
const ORPHEUS_MODEL = 'canopylabs/orpheus-v1-english';
const SPEECH_URL = 'https://api.groq.com/openai/v1/audio/speech';

export interface Pcm {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  data: Uint8Array;
}

/**
 * The PCM inside a WAV file. Walks the chunks (Groq puts a LIST chunk before the
 * data) and accepts a streamed data chunk whose size is unknown (0xFFFFFFFF).
 */
export function parseWav(bytes: Uint8Array): Pcm {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE')
    throw new Error('Not a WAV file');
  let format: Omit<Pcm, 'data'> | undefined;
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ') {
      if (view.getUint16(body, true) !== 1) throw new Error('WAV is not PCM');
      format = {
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        bitsPerSample: view.getUint16(body + 14, true),
      };
    } else if (id === 'data') {
      if (!format) throw new Error('WAV data before its format');
      const end = size === 0xffffffff ? bytes.byteLength : Math.min(bytes.byteLength, body + size);
      return { ...format, data: bytes.subarray(body, end) };
    }
    at = body + size + (size % 2);
  }
  throw new Error('WAV has no data');
}

export interface OrpheusOptions {
  apiKey: string;
  voice: string;
  /** Tests replace it. */
  fetch?: typeof fetch;
}

/**
 * Orpheus on Groq as a LiveKit TTS (ADR-0011). Not streaming: the session sends one
 * sentence at a time, and each request stays under Orpheus's 200 characters.
 */
export class OrpheusTTS extends tts.TTS {
  label = 'groq.orpheus';
  readonly #opts: OrpheusOptions;

  constructor(opts: OrpheusOptions) {
    super(ORPHEUS_SAMPLE_RATE, 1, { streaming: false });
    this.#opts = opts;
  }

  override get model(): string {
    return ORPHEUS_MODEL;
  }

  override get provider(): string {
    return 'api.groq.com';
  }

  synthesize(
    text: string,
    connOptions?: APIConnectOptions,
    abortSignal?: AbortSignal,
  ): tts.ChunkedStream {
    return new OrpheusStream(this, text, this.#opts, connOptions, abortSignal);
  }

  stream(): tts.SynthesizeStream {
    throw new Error('Orpheus does not stream: the session adapts it sentence by sentence');
  }
}

class OrpheusStream extends tts.ChunkedStream {
  label = 'groq.orpheus.ChunkedStream';
  readonly #opts: OrpheusOptions;
  readonly #signal?: AbortSignal;

  constructor(
    owner: OrpheusTTS,
    text: string,
    opts: OrpheusOptions,
    connOptions?: APIConnectOptions,
    abortSignal?: AbortSignal,
  ) {
    super(text, owner, connOptions, abortSignal);
    this.#opts = opts;
    this.#signal = abortSignal;
  }

  protected async run(): Promise<void> {
    const requestId = shortuuid();
    const bytes = new AudioByteStream(ORPHEUS_SAMPLE_RATE, 1);
    const fetchFn = this.#opts.fetch ?? fetch;
    let last: tts.SynthesizedAudio | undefined;
    try {
      for (const piece of speechPieces(this.inputText)) {
        const response = await fetchFn(SPEECH_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.#opts.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: ORPHEUS_MODEL,
            voice: this.#opts.voice,
            input: piece,
            response_format: 'wav',
          }),
          signal: this.#signal,
        });
        if (!response.ok)
          throw new Error(`Orpheus ${response.status}: ${(await response.text()).slice(0, 200)}`);
        const pcm = parseWav(new Uint8Array(await response.arrayBuffer()));
        if (
          pcm.sampleRate !== ORPHEUS_SAMPLE_RATE ||
          pcm.channels !== 1 ||
          pcm.bitsPerSample !== 16
        )
          throw new Error(`Unexpected Orpheus audio: ${pcm.sampleRate} Hz, ${pcm.channels} ch`);
        for (const frame of bytes.write(pcm.data)) {
          if (last) this.queue.put(last);
          last = { requestId, segmentId: requestId, frame, final: false };
        }
      }
      for (const frame of bytes.flush()) {
        if (last) this.queue.put(last);
        last = { requestId, segmentId: requestId, frame, final: false };
      }
      if (last) this.queue.put({ ...last, final: true });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      throw error;
    } finally {
      this.queue.close();
    }
  }
}
