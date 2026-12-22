import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { Server as SocketIoServer } from 'socket.io';
import { createApp } from './app.ts';
import { loadConfig, type Config } from './config.ts';
import { RoomRegistry } from './rooms.ts';
import { SessionStore } from './sessions.ts';
import { attachSignaling } from './signaling.ts';

export interface EasyDropServer {
  app: ReturnType<typeof createApp>;
  httpServer: HttpServer;
  io: SocketIoServer;
  config: Config;
  rooms: RoomRegistry;
  sessions: SessionStore;
  /** Start listening. Resolves with the port actually bound. */
  listen(): Promise<number>;
  close(): Promise<void>;
}

export const SOCKET_PATH = '/ws';

/** How often expired sessions are cleaned out of memory. */
export const SESSION_SWEEP_MS = 30_000;

/** Wire the HTTP app and socket.io together without starting to listen. */
export function createServer(config: Config = loadConfig()): EasyDropServer {
  const app = createApp(config);
  const httpServer = createHttpServer(app);
  const io = new SocketIoServer(httpServer, {
    path: SOCKET_PATH,
    // The app is served from the same origin as the API. No cross-origin use.
    cors: { origin: false },
  });

  const rooms = new RoomRegistry();
  const sessions = new SessionStore();
  attachSignaling(io, rooms, sessions);

  // Sessions are short lived. Without this sweep the in-memory list would
  // grow for as long as the server runs.
  const sweeper = setInterval(() => {
    for (const session of sessions.sweep()) {
      rooms.close(session.code);
    }
  }, SESSION_SWEEP_MS);
  sweeper.unref?.();

  return {
    app,
    httpServer,
    io,
    config,
    rooms,
    sessions,
    listen() {
      return new Promise<number>((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(config.port, config.host, () => {
          const address = httpServer.address();
          resolve(typeof address === 'object' && address !== null ? address.port : config.port);
        });
      });
    },
    close() {
      clearInterval(sweeper);
      return new Promise<void>((resolve) => {
        io.close(() => {
          httpServer.close(() => resolve());
        });
      });
    },
  };
}

/** Start the server and log where it is. */
export async function start(): Promise<EasyDropServer> {
  const server = createServer();
  const port = await server.listen();
  console.log(`EasyDrop server listening on http://${server.config.host}:${port}`);
  return server;
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  start().catch((error: unknown) => {
    console.error('EasyDrop server failed to start:', error);
    process.exitCode = 1;
  });
}
