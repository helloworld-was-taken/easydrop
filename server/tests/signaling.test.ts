import { describe, expect, it } from 'vitest';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import { SESSION_CODE_ALPHABET, SESSION_CODE_LEN, type SignalPayload } from '@easydrop/shared';
import { createServer, type EasyDropServer } from '../src/index.ts';
import type { CreateResult, JoinResult } from '../src/signaling.ts';

const EMPTY_DIST = 'no-such-dist-folder';

async function startServer(): Promise<EasyDropServer> {
  const server = createServer({ port: 0, host: '127.0.0.1', webDist: EMPTY_DIST });
  await server.listen();
  return server;
}

function connect(url: string): ClientSocket {
  return createClient(url, { path: '/ws', transports: ['websocket'], forceNew: true });
}

/** Send a request and wait for the server's acknowledgement. */
function request<T>(socket: ClientSocket, event: string, payload: unknown = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`timed out waiting for the "${event}" acknowledgement`)),
      5000,
    );
    socket.emit(event, payload, (result: T) => {
      clearTimeout(timer);
      resolve(result);
    });
  });
}

/** Wait for one event, failing the test instead of hanging forever. */
function waitFor<T>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for "${event}"`)), 5000);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

describe('signaling', () => {
  it('creates a session with a 6 character code from the unambiguous alphabet', async () => {
    const server = await startServer();
    const port = (server.httpServer.address() as { port: number }).port;
    const client = connect(`http://127.0.0.1:${port}`);

    try {
      const result = await request<CreateResult>(client, 'session:create');

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.code).toHaveLength(SESSION_CODE_LEN);
      for (const character of result.code) {
        expect(SESSION_CODE_ALPHABET).toContain(character);
      }
    } finally {
      client.close();
      await server.close();
    }
  });

  it('gives every session a different code', async () => {
    const server = await startServer();
    const port = (server.httpServer.address() as { port: number }).port;
    const client = connect(`http://127.0.0.1:${port}`);

    try {
      const first = await request<CreateResult>(client, 'session:create');
      const second = await request<CreateResult>(client, 'session:create');

      expect(first.ok && second.ok && first.code !== second.code).toBe(true);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('tells the creator that a peer joined, with the peer id', async () => {
    const server = await startServer();
    const port = (server.httpServer.address() as { port: number }).port;
    const creator = connect(`http://127.0.0.1:${port}`);
    const joiner = connect(`http://127.0.0.1:${port}`);

    try {
      const created = await request<CreateResult>(creator, 'session:create');
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const peerJoined = waitFor<{ peerId: string }>(creator, 'peer:joined');
      const joined = await request<JoinResult>(joiner, 'session:join', { code: created.code });

      expect(joined.ok).toBe(true);
      expect((await peerJoined).peerId).toBe(joiner.id);
    } finally {
      creator.close();
      joiner.close();
      await server.close();
    }
  });

  it('refuses a join with an unknown code', async () => {
    const server = await startServer();
    const port = (server.httpServer.address() as { port: number }).port;
    const client = connect(`http://127.0.0.1:${port}`);

    try {
      const result = await request<JoinResult>(client, 'session:join', { code: 'NOPE1' });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.code).toBe('SESSION_NOT_FOUND');
    } finally {
      client.close();
      await server.close();
    }
  });

  it('relays a signal payload to the addressed peer only', async () => {
    const server = await startServer();
    const port = (server.httpServer.address() as { port: number }).port;
    const creator = connect(`http://127.0.0.1:${port}`);
    const joiner = connect(`http://127.0.0.1:${port}`);
    const stranger = connect(`http://127.0.0.1:${port}`);

    try {
      const created = await request<CreateResult>(creator, 'session:create');
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const peerJoined = waitFor<{ peerId: string }>(creator, 'peer:joined');
      const joined = await request<JoinResult>(joiner, 'session:join', { code: created.code });
      expect(joined.ok).toBe(true);
      const { peerId } = await peerJoined;

      let strangerSawIt = false;
      stranger.on('signal', () => {
        strangerSawIt = true;
      });

      const received = waitFor<{ from: string; payload: SignalPayload }>(joiner, 'signal');
      const payload: SignalPayload = { kind: 'offer', sdp: 'v=0 fake' };
      creator.emit('signal', { to: peerId, payload });

      const signal = await received;
      expect(signal.from).toBe(creator.id);
      expect(signal.payload).toEqual(payload);

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(strangerSawIt).toBe(false);
    } finally {
      creator.close();
      joiner.close();
      stranger.close();
      await server.close();
    }
  });

  it('leaves the old room when the same socket creates a second session', async () => {
    const server = await startServer();
    const port = (server.httpServer.address() as { port: number }).port;
    const client = connect(`http://127.0.0.1:${port}`);
    const joiner = connect(`http://127.0.0.1:${port}`);

    try {
      const first = await request<CreateResult>(client, 'session:create');
      const second = await request<CreateResult>(client, 'session:create');
      expect(first.ok && second.ok).toBe(true);
      if (!first.ok || !second.ok) return;

      let sawPeerJoined = false;
      client.on('peer:joined', () => {
        sawPeerJoined = true;
      });

      // Somebody joins the *first* session. The client is no longer in that
      // room, so it must not hear about it.
      const joined = await request<JoinResult>(joiner, 'session:join', { code: first.code });
      expect(joined.ok).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(sawPeerJoined).toBe(false);
      // Only the joiner is in that room now.
      expect(server.rooms.peers(first.code)).toEqual([joiner.id]);
    } finally {
      client.close();
      joiner.close();
      await server.close();
    }
  });

  it('sends everyone in the room when asked', async () => {
    const server = await startServer();
    const port = (server.httpServer.address() as { port: number }).port;
    const creator = connect(`http://127.0.0.1:${port}`);
    const joiner = connect(`http://127.0.0.1:${port}`);

    try {
      const created = await request<CreateResult>(creator, 'session:create');
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const peerJoined = waitFor<{ peerId: string }>(creator, 'peer:joined');
      const joined = await request<JoinResult>(joiner, 'session:join', { code: created.code });
      expect(joined.ok).toBe(true);
      await peerJoined;

      const list = waitFor<{ peers: string[] }>(joiner, 'peer:list');
      joiner.emit('peer:list');
      const peers = await list;

      // The same list for everybody. Each side takes itself out.
      expect([...peers.peers].sort()).toEqual([creator.id, joiner.id].sort());
    } finally {
      creator.close();
      joiner.close();
      await server.close();
    }
  });

  it('tells the room the peer list when somebody joins and when they leave', async () => {
    const server = await startServer();
    const port = (server.httpServer.address() as { port: number }).port;
    const creator = connect(`http://127.0.0.1:${port}`);
    const joiner = connect(`http://127.0.0.1:${port}`);

    try {
      const created = await request<CreateResult>(creator, 'session:create');
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const listOnJoin = waitFor<{ peers: string[] }>(creator, 'peer:list');
      const joined = await request<JoinResult>(joiner, 'session:join', { code: created.code });
      expect(joined.ok).toBe(true);
      expect([...(await listOnJoin).peers].sort()).toEqual([creator.id, joiner.id].sort());

      const listOnLeave = waitFor<{ peers: string[] }>(creator, 'peer:list');
      joiner.close();
      // The joiner is out. The creator is still in the room, so the list
      // holds only the creator — and the creator's own tab takes itself out.
      expect((await listOnLeave).peers).toEqual([creator.id]);
    } finally {
      creator.close();
      await server.close();
    }
  });

  it('tells the room when a peer leaves', async () => {
    const server = await startServer();
    const port = (server.httpServer.address() as { port: number }).port;
    const creator = connect(`http://127.0.0.1:${port}`);
    const joiner = connect(`http://127.0.0.1:${port}`);

    try {
      const created = await request<CreateResult>(creator, 'session:create');
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const peerJoined = waitFor<{ peerId: string }>(creator, 'peer:joined');
      const joined = await request<JoinResult>(joiner, 'session:join', { code: created.code });
      expect(joined.ok).toBe(true);
      await peerJoined;

      const joinerId = joiner.id;
      const left = waitFor<{ peerId: string }>(creator, 'peer:left');
      joiner.close();

      expect((await left).peerId).toBe(joinerId);
    } finally {
      creator.close();
      await server.close();
    }
  });
});
