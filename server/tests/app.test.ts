import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';

const config = loadConfig({});

describe('config', () => {
  it('falls back to safe defaults', () => {
    const loaded = loadConfig({});
    expect(loaded.port).toBe(3000);
    expect(loaded.host).toBe('0.0.0.0');
    expect(loaded.webDist).toContain('web');
  });

  it('reads the port from the environment', () => {
    expect(loadConfig({ PORT: '8080' }).port).toBe(8080);
  });

  it('ignores a port that is not a number', () => {
    expect(loadConfig({ PORT: 'not-a-port' }).port).toBe(3000);
  });
});

describe('health check', () => {
  it('answers /healthz with ok', async () => {
    const response = await request(createApp(config)).get('/healthz');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
  });
});

describe('unknown routes', () => {
  it('answers 404 for a path that does not exist', async () => {
    const response = await request(
      createApp({ ...config, webDist: join(tmpdir(), 'easydrop-does-not-exist') }),
    ).get('/definitely-not-here');
    expect(response.status).toBe(404);
  });
});

describe('static web app', () => {
  it('serves the built app from the web dist folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'easydrop-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>EasyDrop</title>');

    const response = await request(createApp({ ...config, webDist: dir })).get('/');
    expect(response.status).toBe(200);
    expect(response.text).toContain('EasyDrop');
  });

  it('still answers /healthz when the web dist folder is missing', async () => {
    const response = await request(
      createApp({ ...config, webDist: join(tmpdir(), 'easydrop-does-not-exist') }),
    ).get('/healthz');
    expect(response.status).toBe(200);
  });

  it('serves the app shell for an unknown path when the app is built', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'easydrop-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>EasyDrop</title>');

    const response = await request(createApp({ ...config, webDist: dir })).get('/some/route');
    expect(response.status).toBe(200);
    expect(response.text).toContain('EasyDrop');
  });
});
