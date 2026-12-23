import type { Server as SocketIoServer } from 'socket.io';
import type { SignalPayload } from '@easydrop/shared';
import type { RoomRegistry, RoomSocket } from './rooms.ts';
import type { SessionStore } from './sessions.ts';

/** How long a session lives in Phase 1. Phase 3 makes this user-selectable. */
export const DEFAULT_SESSION_TTL_MS = 5 * 60 * 1000;

export type CreateResult =
  | { ok: true; code: string; expiresAt: number }
  | { ok: false; code: 'SESSION_NOT_FOUND'; message: string };

export type JoinResult = CreateResult;

interface JoinPayload {
  code?: string;
}

interface SignalMessage {
  to?: string;
  payload?: SignalPayload;
}

type Ack<T> = (result: T) => void;

/**
 * The signaling events. The server introduces two browsers and relays opaque
 * payloads between them; it never sees file bytes, and from Phase 3 on it
 * cannot even see the offer, the answer or the ICE candidates.
 *
 * Requests (`session:create`, `session:join`) answer with an acknowledgement.
 * Notifications (`peer:joined`, `peer:left`, `signal`) are events.
 */
export function attachSignaling(io: SocketIoServer, rooms: RoomRegistry, sessions: SessionStore): void {
  io.on('connection', (socket) => {
    let joinedCode: string | null = null;

    const asRoomSocket = socket as unknown as RoomSocket;

    /**
     * Leave the room the socket is in, if any.
     *
     * A socket belongs to one session at a time. Without this, creating a
     * second session would leave the socket in the first room, where it
     * would keep hearing about peers that have nothing to do with it, and
     * the room would never be cleaned up.
     */
    const leaveCurrentRoom = (): void => {
      if (!joinedCode) return;
      const code = joinedCode;
      joinedCode = null;
      rooms.leave(code, asRoomSocket);
      rooms.broadcast(code, 'peer:left', { peerId: socket.id });
      rooms.broadcast(code, 'peer:list', { peers: rooms.peers(code) });
    };

    socket.on('session:create', (_payload: unknown, ack?: Ack<CreateResult>) => {
      const session = sessions.create(DEFAULT_SESSION_TTL_MS);
      leaveCurrentRoom();
      joinedCode = session.code;
      rooms.join(session.code, asRoomSocket);
      ack?.({ ok: true, code: session.code, expiresAt: session.expiresAt });
    });

    socket.on('session:join', (message: JoinPayload, ack?: Ack<JoinResult>) => {
      const wanted = message?.code;
      const session = wanted ? sessions.get(wanted) : undefined;
      if (!session) {
        ack?.({ ok: false, code: 'SESSION_NOT_FOUND', message: 'No session with that code.' });
        return;
      }

      leaveCurrentRoom();
      joinedCode = session.code;
      rooms.join(session.code, asRoomSocket);
      ack?.({ ok: true, code: session.code, expiresAt: session.expiresAt });
      rooms.broadcast(session.code, 'peer:joined', { peerId: socket.id }, socket.id);
      rooms.broadcast(session.code, 'peer:list', { peers: rooms.peers(session.code) });
    });

    socket.on('signal', (message: SignalMessage) => {
      const target = message?.to;
      if (!target || target === socket.id || !joinedCode) return;

      // Only peers inside the same room may talk to each other.
      if (!rooms.peers(joinedCode).includes(target)) return;

      io.to(target).emit('signal', { from: socket.id, payload: message.payload });
    });

    socket.on('peer:list', () => {
      // Everyone in the room, including the one asking. Each side takes
      // itself out; the list is the same for everybody.
      socket.emit('peer:list', { peers: joinedCode ? rooms.peers(joinedCode) : [] });
    });

    socket.on('disconnect', () => {
      leaveCurrentRoom();
    });
  });
}
