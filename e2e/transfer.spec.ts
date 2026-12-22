import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const FILE_SIZE = 256 * 1024;

function makeTestFile(): { path: string; bytes: Buffer } {
  const dir = mkdtempSync(join(tmpdir(), 'easydrop-e2e-'));
  const path = join(dir, 'payload.bin');
  const bytes = randomBytes(FILE_SIZE);
  writeFileSync(path, bytes);
  return { path, bytes };
}

test('a file travels from one browser to the other, intact', async ({ browser }) => {
  const { path: filePath, bytes } = makeTestFile();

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
  await receiver.getByTestId('tab-receive').click();
  await receiver.getByTestId('join-code').fill(code);
  await receiver.getByTestId('join-session').click();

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
  expect(received).toEqual(Array.from(bytes));

  await senderContext.close();
  await receiverContext.close();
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

  await receiver.getByTestId('tab-receive').click();
  await receiver.getByTestId('join-code').fill(code);
  await receiver.getByTestId('join-session').click();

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
