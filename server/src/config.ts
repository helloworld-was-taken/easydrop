import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  /** TCP port for HTTP and socket.io. */
  port: number;
  /** Interface to bind. */
  host: string;
  /** Absolute path of the built web app. */
  webDist: string;
}

export const DEFAULT_PORT = 3000;
export const DEFAULT_HOST = '0.0.0.0';

function parsePort(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PORT;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return DEFAULT_PORT;
  return parsed;
}

/**
 * Read every setting from the environment in one place, so the rest of the
 * server never touches process.env.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const webDist = env.WEB_DIST
    ? path.resolve(env.WEB_DIST)
    : fileURLToPath(new URL('../../web/dist', import.meta.url));

  return {
    port: parsePort(env.PORT),
    host: env.HOST?.trim() || DEFAULT_HOST,
    webDist,
  };
}
