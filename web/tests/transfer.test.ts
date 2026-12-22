import { describe, expect, it, vi } from 'vitest';
import { CHUNK_SIZE } from '@easydrop/shared';
import { sha256, treeDigest } from '../src/lib/crypto.ts';
import { chunkFile, receiveTransfer, sendFile, type DataChannelLike } from '../src/lib/transfer.ts';

class FakeChannel implements DataChannelLike {
  binaryType = 'arraybuffer';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  readyState = 'open';
  sent: (string | ArrayBuffer)[] = [];
  maxBufferedAmount = 0;
  autoDrain = true;

  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  send(data: ArrayBuffer | ArrayBufferView | string): void {
    if (typeof data === 'string') {
      this.sent.push(data);
      this.bufferedAmount += data.length;
    } else if (data instanceof ArrayBuffer) {
      this.sent.push(data);
      this.bufferedAmount += data.byteLength;
    } else {
      this.sent.push(data.buffer as ArrayBuffer);
      this.bufferedAmount += data.byteLength;
    }
    this.maxBufferedAmount = Math.max(this.maxBufferedAmount, this.bufferedAmount);
    if (this.autoDrain) this.scheduleDrain();
  }

  close(): void {
    this.readyState = 'closed';
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  /** Hand a message to the receiver, the way a real data channel would. */
  async deliver(data: string | ArrayBuffer): Promise<void> {
    for (const listener of [...(this.listeners.get('message') ?? [])]) {
      listener({ data });
    }
  }

  private scheduleDrain(): void {
    setTimeout(() => {
      this.bufferedAmount = 0;
      for (const listener of [...(this.listeners.get('bufferedamountlow') ?? [])]) {
        listener({});
      }
    }, 0);
  }
}

function bytesOfSize(size: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) {
    bytes[i] = i % 251;
  }
  return bytes;
}

async function collect(chunks: AsyncIterable<Uint8Array<ArrayBuffer>>): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for await (const chunk of chunks) {
    parts.push(chunk);
  }
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const all = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    all.set(part, offset);
    offset += part.length;
  }
  return all;
}

describe('chunkFile', () => {
  it('splits a file into 16 KB chunks', async () => {
    const file = new Blob([bytesOfSize(40 * 1024)]);

    const sizes: number[] = [];
    for await (const chunk of chunkFile(file)) {
      sizes.push(chunk.length);
    }

    expect(sizes).toEqual([CHUNK_SIZE, CHUNK_SIZE, 8 * 1024]);
  });

  it('keeps every byte, in order', async () => {
    const original = bytesOfSize(40 * 1024 + 17);

    const received = await collect(chunkFile(new Blob([original])));

    expect(Array.from(received)).toEqual(Array.from(original));
  });

  it('produces no chunks for an empty file', async () => {
    const sizes: number[] = [];
    for await (const chunk of chunkFile(new Blob([]))) {
      sizes.push(chunk.length);
    }
    expect(sizes).toEqual([]);
  });
});

describe('sendFile', () => {
  it('sends every chunk and never lets the buffer grow past the high water mark', async () => {
    const channel = new FakeChannel();
    const file = new Blob([bytesOfSize(1024 * 1024)]);

    const result = await sendFile(channel, file, { highWaterMark: 256 * 1024 });

    expect(result.bytes).toBe(1024 * 1024);
    expect(result.chunks).toBe(64);
    expect(channel.maxBufferedAmount).toBeLessThanOrEqual(256 * 1024);
  });

  it('sends a manifest before the chunks and a done message after them', async () => {
    const channel = new FakeChannel();

    await sendFile(channel, new Blob([bytesOfSize(100)]), { name: 'note.txt', mime: 'text/plain' });

    const first = JSON.parse(channel.sent[0] as string) as { t: string; name: string };
    const last = JSON.parse(channel.sent[channel.sent.length - 1] as string) as { t: string };

    expect(first.t).toBe('manifest');
    expect(first.name).toBe('note.txt');
    expect(last.t).toBe('done');
  });

  it('reports the digest of the file it sent', async () => {
    const channel = new FakeChannel();
    const bytes = bytesOfSize(1000);

    const result = await sendFile(channel, new Blob([bytes]));

    const expected = await treeDigest([await sha256(bytes)]);
    expect(result.digest).toBe(expected);
  });
});

describe('receiveTransfer', () => {
  it('reassembles the file, in order, and checks the digest', async () => {
    const sender = new FakeChannel();
    const receiver = new FakeChannel();
    const bytes = bytesOfSize(40 * 1024 + 17);

    const received = receiveTransfer(receiver);
    const sent = await sendFile(sender, new Blob([bytes]), { name: 'data.bin' });
    for (const message of sender.sent) {
      await receiver.deliver(message);
    }
    const result = await received;

    expect(result.manifest.name).toBe('data.bin');
    expect(result.complete).toBe(true);
    expect(result.missingChunks).toEqual([]);
    expect(result.digest).toBe(sent.digest);
    expect(new Uint8Array(await result.blob.arrayBuffer())).toEqual(bytes);
  });

  it('reports progress that reaches 100 percent exactly once', async () => {
    const sender = new FakeChannel();
    const receiver = new FakeChannel();
    const percentages: number[] = [];

    const received = receiveTransfer(receiver, {
      onProgress: (progress) => percentages.push(progress.percent),
    });
    await sendFile(sender, new Blob([bytesOfSize(40 * 1024 + 17)]));
    for (const message of sender.sent) {
      await receiver.deliver(message);
    }
    await received;

    expect(percentages.filter((percent) => percent === 100)).toHaveLength(1);
    expect(percentages.at(-1)).toBe(100);
  });

  it('spots a missing chunk', async () => {
    const sender = new FakeChannel();
    const receiver = new FakeChannel();

    const received = receiveTransfer(receiver);
    await sendFile(sender, new Blob([bytesOfSize(40 * 1024)]));
    // Drop the middle chunk. sent[0] is the manifest, so sent[2] is chunk 1.
    const withoutMiddle = sender.sent.filter((_message, index) => index !== 2);
    for (const message of withoutMiddle) {
      await receiver.deliver(message);
    }
    const result = await received;

    expect(result.complete).toBe(false);
    expect(result.missingChunks).toEqual([1]);
  });

  it('accepts an empty file', async () => {
    const sender = new FakeChannel();
    const receiver = new FakeChannel();

    const received = receiveTransfer(receiver);
    const sent = await sendFile(sender, new Blob([]));
    for (const message of sender.sent) {
      await receiver.deliver(message);
    }
    const result = await received;

    expect(result.complete).toBe(true);
    expect(result.blob.size).toBe(0);
    expect(result.digest).toBe(sent.digest);
  });

  it('gives up when the other side stops sending', async () => {
    vi.useFakeTimers();
    try {
      const receiver = new FakeChannel();
      const received = receiveTransfer(receiver, { stallTimeoutMs: 1000 });

      const failure = received.then(
        () => 'resolved',
        (error: Error) => error.message,
      );

      await vi.advanceTimersByTimeAsync(1500);

      expect(await failure).toContain('stalled');
    } finally {
      vi.useRealTimers();
    }
  });
});
