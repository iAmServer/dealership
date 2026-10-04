import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { hasPermission } from '@dealership/config';
import type { ConversationEvent, StaffServerEvent } from '@dealership/types';
import type { WebSocket } from 'ws';
import { Public } from '../auth/public.decorator.js';
import { principalFromClaims, type AccessTokenClaims } from '../auth/tokens.js';
import { ConversationEventsService } from '../realtime/conversation-events.service.js';

interface Connection {
  unsubscribe?: () => void;
  expiry?: NodeJS.Timeout;
}

/**
 * Live dashboard updates (`/staff/ws`, Stage 8.1). Staff authenticate with their
 * access token and receive their own dealership's conversation events only. The
 * socket closes when the token expires; the dashboard reconnects with a new one.
 */
@WebSocketGateway({ path: '/staff/ws' })
@Public()
export class StaffGateway implements OnGatewayDisconnect {
  private readonly logger = new Logger(StaffGateway.name);
  private readonly connections = new WeakMap<WebSocket, Connection>();

  constructor(
    private readonly jwt: JwtService,
    private readonly events: ConversationEventsService,
  ) {}

  handleDisconnect(client: WebSocket): void {
    this.release(client);
  }

  @SubscribeMessage('auth')
  async auth(@ConnectedSocket() client: WebSocket, @MessageBody() data: { token?: string }) {
    let claims: AccessTokenClaims & { exp?: number };
    try {
      claims = await this.jwt.verifyAsync(String(data?.token ?? ''));
    } catch {
      return this.reject(client, 'AUTH_UNAUTHENTICATED', 4401);
    }
    const principal = principalFromClaims(claims);
    if (!hasPermission(principal.role, 'conversations:read'))
      return this.reject(client, 'AUTH_FORBIDDEN', 4403);
    if (!principal.dealershipId) return this.reject(client, 'TENANT_REQUIRED', 4403);

    this.release(client);
    const connection: Connection = {
      unsubscribe: await this.events.subscribe(principal.dealershipId, (event) =>
        this.forward(client, event),
      ),
    };
    if (claims.exp)
      connection.expiry = setTimeout(
        () => client.close(4401, 'token expired'),
        Math.max(0, claims.exp * 1000 - Date.now()),
      );
    this.connections.set(client, connection);
    this.send(client, { event: 'ready', data: { dealershipId: principal.dealershipId } });
  }

  private forward(client: WebSocket, event: ConversationEvent): void {
    if (event.type === 'conversation.updated')
      this.send(client, { event: 'conversation.updated', data: event.conversation });
    else
      this.send(client, {
        event: 'message.created',
        data: { conversationId: event.conversationId, message: event.message },
      });
  }

  private reject(client: WebSocket, code: string, closeCode: number): void {
    this.send(client, { event: 'error', data: { code } });
    client.close(closeCode, code);
  }

  private release(client: WebSocket): void {
    const connection = this.connections.get(client);
    connection?.unsubscribe?.();
    clearTimeout(connection?.expiry);
    this.connections.delete(client);
  }

  private send(client: WebSocket, message: StaffServerEvent): void {
    try {
      if (client.readyState === client.OPEN) client.send(JSON.stringify(message));
    } catch (error) {
      this.logger.warn(`Staff socket send failed: ${(error as Error).message}`);
    }
  }
}
