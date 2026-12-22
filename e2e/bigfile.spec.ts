import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test('a 100 MB file transfers without freezing the tab', async ({ browser }) => {
  const dir = mkdtempSync(join(tmpdir(), 'easydrop-big-'));
  const path = join(dir, 'big.bin');
  writeFileSync(path, randomBytes(100 * 1024 * 1024));

  const senderContext = await browser.newContext();
  const receiverContext = await browser.newContext();
  const sender = await senderContext.newPage();
  const receiver = await receiverContext.newPage();

  await sender.goto('/');
  await receiver.goto('/');

  await sender.getByTestId('file-input').setInputFiles(path);
  await sender.getByTestId('create-session').click();
  const code = (await sender.getByTestId('session-code').textContent())?.trim() ?? '';

  await receiver.getByTestId('tab-receive').click();
  await receiver.getByTestId('join-code').fill(code);
  await receiver.getByTestId('join-session').click();

  await expect(sender.getByTestId('send-file')).toBeEnabled({ timeout: 30_000 });

  const started = Date.now();
  await sender.getByTestId('send-file').click();
  await expect(receiver.getByTestId('digest-ok')).toBeVisible({ timeout: 300_000 });
  const seconds = (Date.now() - started) / 1000;

  const senderDigest = (await sender.getByTestId('digest-value').textContent())?.trim() ?? '';
  const receiverDigest = (await receiver.getByTestId('digest-value').textContent())?.trim() ?? '';
  expect(receiverDigest).toBe(senderDigest);

  console.log(`100 MB transferred in ${seconds.toFixed(1)} s`);

  // The tab must still answer questions after the transfer.
  await expect(sender.getByTestId('status')).toBeVisible();

  await senderContext.close();
  await receiverContext.close();
});
