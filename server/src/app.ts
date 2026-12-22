import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Config } from './config';

/**
 * Build the HTTP app: a health check, the built web app, and a 404 for
 * everything else. socket.io is attached to the HTTP server, not to the app.
 */
export function createApp(config: Config): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  if (fs.existsSync(config.webDist)) {
    app.use(express.static(config.webDist, { index: 'index.html' }));

    // Single page app fallback: any other GET gets the app shell.
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      res.sendFile(path.join(config.webDist, 'index.html'), (err) => {
        if (err) next();
      });
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  return app;
}
