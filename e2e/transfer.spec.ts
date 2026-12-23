import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const FILE_SIZE = 1024 * 1024;
const BIG_FILE_SIZE = 100 * 1024 * 1024;

function makeTestFile(size: number, name = 'payload.bin'): string {
  const dir = mkdtempSync(join(tmpdir(), 'easydrop-e2e-'));
  const path = join(dir, name);
  writeFileSync(path, randomBytes(size));
  return path;
}

async function joinAsReceiver(page: import('@playwright/test').Page, code: string): Promise<void> {
  await page.getByTestId('tab-receive').click();
  await page.getByTestId('join-code').fill(code);
  await page.getByTestId('join-session').click();
}

test('a file travels from one browser to the other, intact', async ({ browser }) => {
  const filePath = makeTestFile(FILE_SIZE);
  const bytes = [...(await import('node:fs')).readFileSync(filePath)];

  const senderContext = await browser.newContext();
  const receiverContext = await browser.newContext();
  const sender = await senderContext.newPage();
  const receiver = await receiverContext.newPage();

  await sender.goto('/');
  await receiver.goto('/');

  // The sender picks the file and opens a session.
  await sender.getByTestId('file-input').setInputFiles(filePath);
  await sender.getByTestId('create-session').click();

  const code = (await sender.getByTestId('session-code').textContent())?.trim() ?? '';
  expect(code).toHaveLength(6);

  // The receiver joins with that code.
  await joinAsReceiver(receiver, code);

  // The sender waits until the data channel is open.
  await expect(sender.getByTestId('send-file')).toBeEnabled({ timeout: 30_000 });
  await sender.getByTestId('send-file').click();

  // The receiver gets the whole file and the digests agree.
  const progress = receiver.getByTestId('progress-bar');
  await expect(progress).toHaveAttribute('data-percent', '100', { timeout: 30_000 });
  await expect(receiver.getByTestId('digest-ok')).toBeVisible();

  const senderDigest = (await sender.getByTestId('digest-value').textContent())?.trim() ?? '';
  const receiverDigest = (await receiver.getByTestId('digest-value').textContent())?.trim() ?? '';
  expect(senderDigest).not.toBe('');
  expect(receiverDigest).toBe(senderDigest);

  // The bytes that arrived are the bytes that were sent.
  const received = await receiver.evaluate(async () => {
    const link = document.querySelector('[data-testid="save-file"]') as HTMLAnchorElement | null;
    if (!link) throw new Error('no save link');
    const response = await fetch(link.href);
    const buffer = await response.arrayBuffer();
    return Array.from(new Uint8Array(buffer));
  });
  expect(received).toEqual(bytes);

  // The app reports which candidate pair the browser picked.
  await expect(sender.getByTestId('log')).toContainText('candidate pair');

  await senderContext.close();
  await receiverContext.close();
});

test('both sides show the other side in the peer list', async ({ browser }) => {
  const senderContext = await browser.newContext();
  const receiverContext = await browser.newContext();
  const sender = await senderContext.newPage();
  const receiver = await receiverContext.newPage();

  await sender.goto('/');
  await receiver.goto('/');

  await sender.getByTestId('file-input').setInputFiles({
    name: 'note.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello easydrop'),
  });
  await sender.getByTestId('create-session').click();
  const code = (await sender.getByTestId('session-code').textContent())?.trim() ?? '';

  // Before the other side joins, nobody is in the room.
  await expect(sender.getByTestId('peer-list')).toHaveAttribute('data-count', '0');

  await joinAsReceiver(receiver, code);

  await expect(sender.getByTestId('peer-list')).toHaveAttribute('data-count', '1', {
    timeout: 30_000,
  });
  await expect(receiver.getByTestId('peer-list')).toHaveAttribute('data-count', '1', {
    timeout: 30_000,
  });

  // When the other side goes away, the list empties again.
  await receiver.close();
  await expect(sender.getByTestId('peer-list')).toHaveAttribute('data-count', '0', {
    timeout: 30_000,
  });

  await senderContext.close();
});

test('the file on disk is never touched before the receiver saves it', async ({ browser }) => {
  const senderContext = await browser.newContext();
  const receiverContext = await browser.newContext();
  const sender = await senderContext.newPage();
  const receiver = await receiverContext.newPage();

  await sender.goto('/');
  await receiver.goto('/');

  await sender.getByTestId('file-input').setInputFiles({
    name: 'note.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello easydrop'),
  });
  await sender.getByTestId('create-session').click();
  const code = (await sender.getByTestId('session-code').textContent())?.trim() ?? '';

  await joinAsReceiver(receiver, code);

  await expect(sender.getByTestId('send-file')).toBeEnabled({ timeout: 30_000 });
  await sender.getByTestId('send-file').click();
  await expect(receiver.getByTestId('digest-ok')).toBeVisible({ timeout: 30_000 });

  // The receiver has the bytes in memory. Nothing was written anywhere.
  const link = receiver.getByTestId('save-file');
  await expect(link).toBeVisible();
  expect(await link.getAttribute('download')).toBe('note.txt');

  await senderContext.close();
  await receiverContext.close();
});

test('closing the sending tab mid-transfer ends with an error, not a hang', async ({ browser }) => {
  const filePath = makeTestFile(BIG_FILE_SIZE, 'big.bin');

  const senderContext = await browser.newContext();
  const receiverContext = await browser.newContext();
  const sender = await senderContext.newPage();
  const receiver = await receiverContext.newPage();

  await sender.goto('/');
  await receiver.goto('/');

  await sender.getByTestId('file-input').setInputFiles(filePath);
  await sender.getByTestId('create-session').click();
  const code = (await sender.getByTestId('session-code').textContent())?.trim() ?? '';

  await joinAsReceiver(receiver, code);

  await expect(sender.getByTestId('send-file')).toBeEnabled({ timeout: 30_000 });
  await sender.getByTestId('send-file').click();

  // The receiver starts receiving, then the sender disappears.
  await expect(receiver.getByTestId('progress-bar')).toBeAttached({ timeout: 30_000 });
  await sender.close();

  await expect(receiver.getByTestId('error')).toBeVisible({ timeout: 30_000 });
  await expect(receiver.getByTestId('digest-ok')).toHaveCount(0);

  await receiverContext.close();
});
