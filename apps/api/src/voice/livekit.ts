import { livekitConfigured, type LiveKitEnv } from '@dealership/config/node';
import { VOICE_AGENT_NAME } from '@dealership/config';
import { AccessToken, AgentDispatchClient, RoomServiceClient } from 'livekit-server-sdk';

/** LiveKit for voice calls (ADR-0011); tests replace it. `null` when LiveKit isn't configured. */
export const LIVEKIT = Symbol('LIVEKIT');

export interface LiveKitRooms {
  /** What the browser connects to. */
  readonly url: string;
  /** Creates the room and dispatches the voice agent into it, with the call's id as metadata. */
  open(roomName: string, metadata: string): Promise<void>;
  /** A visitor's token for this room only: microphone in, the agent's audio and captions out. */
  participantToken(roomName: string, identity: string, ttlSeconds: number): Promise<string>;
  /** Ends the call for everyone in it. */
  close(roomName: string): Promise<void>;
}

/** The server API's address: LiveKit's `wss://` URL over HTTPS. */
const httpUrl = (url: string) => url.replace(/^ws/, 'http');

export function liveKitRooms(env: LiveKitEnv): LiveKitRooms | null {
  if (!livekitConfigured(env)) return null;
  const url = env.LIVEKIT_URL!;
  const key = env.LIVEKIT_API_KEY!;
  const secret = env.LIVEKIT_API_SECRET!;
  const rooms = new RoomServiceClient(httpUrl(url), key, secret);
  const dispatch = new AgentDispatchClient(httpUrl(url), key, secret);
  return {
    url,
    async open(roomName, metadata) {
      // Two participants: the visitor and the agent. An empty room closes after a minute.
      await rooms.createRoom({
        name: roomName,
        emptyTimeout: 60,
        departureTimeout: 10,
        maxParticipants: 2,
      });
      await dispatch.createDispatch(roomName, VOICE_AGENT_NAME, { metadata });
    },
    async participantToken(roomName, identity, ttlSeconds) {
      const token = new AccessToken(key, secret, { identity, ttl: ttlSeconds });
      token.addGrant({
        room: roomName,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: false,
        canUpdateOwnMetadata: false,
      });
      return token.toJwt();
    },
    async close(roomName) {
      await rooms.deleteRoom(roomName);
    },
  };
}
