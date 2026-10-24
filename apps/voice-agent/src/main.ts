import { VOICE_AGENT_NAME } from '@dealership/config';
import { parseEnv, voiceAgentEnvSchema } from '@dealership/config/node';
import { cli, ServerOptions } from '@livekit/agents';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The voice agent worker (Stage 12.2, ADR-0011). It registers with LiveKit (Cloud or a
 * self-hosted server) under VOICE_AGENT_NAME; the API dispatches it into each call's room.
 * `dev` for local work, `start` in production.
 */
// `pnpm dev` runs every app: without LiveKit configured, the voice agent stays off locally.
if (process.env.NODE_ENV !== 'production' && !process.env.LIVEKIT_URL?.trim()) {
  console.warn('LIVEKIT_URL is not set: the voice agent is not started (see .env.example).');
  process.exit(0);
}
const env = parseEnv(voiceAgentEnvSchema);
// agent.ts under tsx (`dev`), agent.js once built (`start`).
const agentFile = `./agent${extname(fileURLToPath(import.meta.url))}`;

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(new URL(agentFile, import.meta.url)),
    agentName: VOICE_AGENT_NAME,
    wsURL: env.LIVEKIT_URL,
    apiKey: env.LIVEKIT_API_KEY,
    apiSecret: env.LIVEKIT_API_SECRET,
  }),
);
