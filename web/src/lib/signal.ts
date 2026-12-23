import { io, type Socket } from 'socket.io-client';
import type { SignalPayload } from '@easydrop/shared';

export interface CreateResult {
  ok: boolean;
  code?: string;
  expiresAt?: number;
  message?: string;
}

/**
 * The thin layer over socket.io. It only introduces the two browsers and
 * relays opaque payloads between them. From Phase 3 on the payload is an
 * AES-GCM ciphertext and this layer does not change.
 */
export class SignalClient {
  private socket: Socket | null = null;

  /** Connect to the signaling server. */
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = io({ path: '/ws', transports: ['websocket'] });
      this.socket = socket;

      const onError = (error: Error) => reject(error);
      socket.once('connect', () => {
        socket.off('connect_error', onError);
        resolve();
      });
      socket.once('connect_error', onError);
    });
  }

  /** Ask the server for a new session. */
  createSession(): Promise<CreateResult> {
    return this.request('session:create', {});
  }

  /** Join an existing session with its code. */
  joinSession(code: string): Promise<CreateResult> {
    return this.request('session:join', { code });
  }

  /** Send a signaling payload to one peer. */
  sendSignal(to: string, payload: SignalPayload): void {
    this.socket?.emit('signal', { to, payload });
  }

  onPeerJoined(handler: (peerId: string) => void): void {
    this.socket?.on('peer:joined', (message: { peerId: string }) => handler(message.peerId));
  }

  onPeerLeft(handler: (peerId: string) => void): void {
    this.socket?.on('peer:left', (message: { peerId: string }) => handler(message.peerId));
  }

  /** The peers currently in the room, not including this tab. */
  onPeerList(handler: (peers: string[]) => void): void {
    this.socket?.on('peer:list', (message: { peers: string[] }) => handler(message.peers));
  }

  /** This tab's own socket id. The peer list holds it, so it has to go. */
  get id(): string | undefined {
    return this.socket?.id;
  }

  onSignal(handler: (from: string, payload: SignalPayload) => void): void {
    this.socket?.on('signal', (message: { from: string; payload: SignalPayload }) =>
      handler(message.from, message.payload),
    );
  }

  disconnect(): void {
    this.socket?.close();
    this.socket = null;
  }

  private request(event: string, payload: unknown): Promise<CreateResult> {
    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error('not connected to the signaling server'));
        return;
      }
      this.socket.timeout(10_000).emit(event, payload, (error: Error | null, result: CreateResult) => {
        if (error) {
          reject(new Error(`the server did not answer "${event}"`));
          return;
        }
        resolve(result);
      });
    });
  }
}
