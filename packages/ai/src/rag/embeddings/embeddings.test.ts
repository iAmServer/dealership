import { describe, expect, it, vi } from 'vitest';
import { createEmbeddings, embeddingsProviderOf } from './create-embeddings.js';
import { HashingEmbeddings } from './hashing-embeddings.js';
import { PineconeEmbeddings } from './pinecone-embeddings.js';

describe('embeddingsProviderOf', () => {
  it('prefers OpenAI, then Pinecone, then the offline stand-in', () => {
    expect(embeddingsProviderOf({ openAiApiKey: 'sk', pineconeApiKey: 'pc' })).toBe('openai');
    expect(embeddingsProviderOf({ pineconeApiKey: 'pc' })).toBe('pinecone');
    expect(embeddingsProviderOf({})).toBeNull();
  });

  it('follows an explicit choice', () => {
    expect(
      embeddingsProviderOf({
        openAiApiKey: 'sk',
        pineconeApiKey: 'pc',
        embeddingsProvider: 'pinecone',
      }),
    ).toBe('pinecone');
  });
});

describe('createEmbeddings', () => {
  it('uses Pinecone with only a Pinecone key (e.g. chat on Groq)', () => {
    expect(createEmbeddings({ pineconeApiKey: 'pc' })).toBeInstanceOf(PineconeEmbeddings);
    expect(createEmbeddings({})).toBeInstanceOf(HashingEmbeddings);
  });

  it('refuses a chosen provider without its key', () => {
    expect(() => createEmbeddings({ embeddingsProvider: 'openai' })).toThrow(/OPENAI_API_KEY/);
    expect(() => createEmbeddings({ embeddingsProvider: 'pinecone' })).toThrow(/PINECONE_API_KEY/);
  });
});

describe('PineconeEmbeddings', () => {
  const fakeInference = () =>
    vi.fn(async ({ inputs }: { inputs: string[] }) => ({
      model: 'multilingual-e5-large',
      vectorType: 'dense',
      usage: {},
      data: inputs.map((text) => ({ vectorType: 'dense', values: [text.length, 1] })),
    }));

  it('embeds documents as passages in batches of 96, in order', async () => {
    const embed = fakeInference();
    const texts = Array.from({ length: 100 }, (_, i) => 'x'.repeat(i + 1));
    const vectors = await new PineconeEmbeddings({ embed } as never).embedDocuments(texts);
    expect(vectors.map(([length]) => length)).toEqual(texts.map((text) => text.length));
    expect(embed).toHaveBeenCalledTimes(2);
    expect(embed.mock.calls[0]![0]).toMatchObject({
      model: 'multilingual-e5-large',
      parameters: { inputType: 'passage', truncate: 'END' },
    });
    expect(embed.mock.calls[1]![0].inputs).toHaveLength(4);
  });

  it('embeds a question as a query', async () => {
    const embed = fakeInference();
    expect(await new PineconeEmbeddings({ embed } as never).embedQuery('Heures?')).toEqual([7, 1]);
    expect(embed.mock.calls[0]![0]).toMatchObject({ parameters: { inputType: 'query' } });
  });
});
