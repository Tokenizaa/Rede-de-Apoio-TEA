import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyIdTokenString } from '../middleware/auth.ts';
import { sanitizeText } from './moderation.ts';

interface ConnectedClient {
  ws: WebSocket;
  uid: string;
  displayName: string;
  presenceVisible: boolean;
  rooms: Set<string>;
}

type IncomingWsEvent =
  | { type: 'auth'; token: string; displayName?: string; presenceVisible?: boolean }
  | { type: 'room:join'; conversationId: string }
  | { type: 'room:leave'; conversationId: string }
  | { type: 'chat:typing'; conversationId: string; isTyping: boolean }
  | { type: 'chat:message'; conversationId: string; messageId: string; body: string; senderName: string; createdAt: string }
  | { type: 'presence:set'; visible: boolean };

export class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, ConnectedClient>();

  attach(httpServer: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });

    this.wss.on('connection', (ws) => {
      ws.on('message', async (raw) => {
        try {
          const msg = JSON.parse(String(raw)) as IncomingWsEvent;
          await this.handleMessage(ws, msg);
        } catch {
          this.send(ws, { type: 'error', message: 'Evento inválido.' });
        }
      });

      ws.on('close', () => {
        const client = this.clients.get(ws);
        if (client) {
          this.clients.delete(ws);
          this.broadcastPresence();
        }
      });
    });
  }

  private send(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private broadcastPresence(): void {
    const onlineUids = Array.from(
      new Set(
        Array.from(this.clients.values())
          .filter((c) => c.presenceVisible)
          .map((c) => c.uid),
      ),
    );
    const payload = JSON.stringify({ type: 'presence:list', onlineUids });
    for (const client of this.clients.values()) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(payload);
      }
    }
  }

  private async handleMessage(ws: WebSocket, msg: IncomingWsEvent): Promise<void> {
    if (msg.type === 'auth') {
      try {
        const decoded = await verifyIdTokenString(msg.token);
        if (!decoded.email_verified) {
          this.send(ws, { type: 'error', message: 'E-mail não verificado.' });
          return;
        }
        const client: ConnectedClient = {
          ws,
          uid: decoded.uid,
          displayName: sanitizeText(msg.displayName || decoded.name || 'Responsável').slice(0, 80),
          presenceVisible: msg.presenceVisible !== false,
          rooms: new Set<string>(),
        };
        this.clients.set(ws, client);
        this.send(ws, { type: 'auth:ok', uid: client.uid });
        this.broadcastPresence();
      } catch {
        this.send(ws, { type: 'error', message: 'Falha na autenticação em tempo real.' });
      }
      return;
    }

    const client = this.clients.get(ws);
    if (!client) {
      this.send(ws, { type: 'error', message: 'Conecte e autentique antes de enviar eventos.' });
      return;
    }

    if (msg.type === 'presence:set') {
      client.presenceVisible = Boolean(msg.visible);
      this.broadcastPresence();
      return;
    }

    if (msg.type === 'room:join') {
      if (typeof msg.conversationId === 'string' && /^[a-zA-Z0-9_\-]+$/.test(msg.conversationId)) {
        client.rooms.add(msg.conversationId);
        this.send(ws, { type: 'room:joined', conversationId: msg.conversationId });
      }
      return;
    }

    if (msg.type === 'room:leave') {
      client.rooms.delete(msg.conversationId);
      return;
    }

    if (msg.type === 'chat:typing') {
      if (!client.rooms.has(msg.conversationId)) return;
      this.broadcastToRoom(
        msg.conversationId,
        {
          type: 'chat:typing',
          conversationId: msg.conversationId,
          uid: client.uid,
          displayName: client.displayName,
          isTyping: Boolean(msg.isTyping),
        },
        client.uid,
      );
      return;
    }

    if (msg.type === 'chat:message') {
      if (!client.rooms.has(msg.conversationId)) return;
      const body = sanitizeText(msg.body || '').slice(0, 2000);
      if (!body) return;
      this.broadcastToRoom(
        msg.conversationId,
        {
          type: 'chat:message',
          conversationId: msg.conversationId,
          messageId: msg.messageId,
          senderUid: client.uid,
          senderName: client.displayName,
          body,
          createdAt: msg.createdAt,
        },
        client.uid,
      );
    }
  }

  private broadcastToRoom(conversationId: string, payload: unknown, excludeUid?: string): void {
    const serialized = JSON.stringify(payload);
    for (const client of this.clients.values()) {
      if (excludeUid && client.uid === excludeUid) continue;
      if (client.rooms.has(conversationId) && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }
}

export const realtimeHub = new RealtimeHub();
