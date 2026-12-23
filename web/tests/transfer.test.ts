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

/**
 * A data channel that behaves like a browser.
 *
 * The important difference from the simple fake above: `bufferedamountlow`
 * fires only when the buffer *decreases past* the threshold. A browser
 * compares the amount it is replacing with the threshold, so a buffer that
 * is already below the threshold never raises the event again — it just
 * keeps shrinking. The simple fake fires on every drain, which hides the
 * bug that hangs the transfer.
 */
class BrowserLikeChannel implements DataChannelLike {
  binaryType = 'arraybuffer';
  readyState = 'open';
  sent: (string | ArrayBuffer)[] = [];
  maxBufferedAmount = 0;

  private buffer = 0;
  private threshold = 0;
  private lowReached = false;
  private draining = false;
  /** Set to false to model a link that has gone quiet. */
  autoDrain = true;
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  get bufferedAmount(): number {
    return this.buffer;
  }

  get bufferedAmountLowThreshold(): number {
    return this.threshold;
  }

  set bufferedAmountLowThreshold(value: number) {
    // A browser ignores a threshold of zero.
    this.threshold = Math.max(1, value);
  }

  send(data: ArrayBuffer | ArrayBufferView | string): void {
    if (typeof data === 'string') {
      this.sent.push(data);
      this.buffer += data.length;
    } else if (data instanceof ArrayBuffer) {
      this.sent.push(data);
      this.buffer += data.byteLength;
    } else {
      this.sent.push(data.buffer as ArrayBuffer);
      this.buffer += data.byteLength;
    }
    this.maxBufferedAmount = Math.max(this.maxBufferedAmount, this.buffer);
    if (this.buffer > this.threshold) this.lowReached = false;
    this.scheduleDrain();
  }

  close(): void {
    this.readyState = 'closed';
    for (const listener of [...(this.listeners.get('close') ?? [])]) {
      listener({});
    }
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  /** The browser empties the send buffer as fast as the link allows. */
  private scheduleDrain(): void {
    if (this.draining || !this.autoDrain) return;
    this.draining = true;
    setTimeout(() => {
      this.draining = false;
      const previous = this.buffer;
      this.buffer = 0;
      // The event fires only when the amount being replaced was above the
      // threshold and the new amount is at or below it.
      if (previous > this.threshold && this.buffer <= this.threshold && !this.lowReached) {
        this.lowReached = true;
        for (const listener of [...(this.listeners.get('bufferedamountlow') ?? [])]) {
          listener({});
        }
      }
      if (this.buffer > 0) this.scheduleDrain();
    }, 0);
  }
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

  it('keeps sending when the buffer drains past the threshold', async () => {
    // The browser raises `bufferedamountlow` only when the buffer decreases
    // past the threshold. If the sender pauses above that point, the event
    // never arrives and the transfer hangs forever.
    const channel = new BrowserLikeChannel();
    const file = new Blob([bytesOfSize(1024 * 1024)]);

    const result = await sendFile(channel, file, { highWaterMark: 256 * 1024 });

    expect(result.bytes).toBe(1024 * 1024);
    expect(result.chunks).toBe(64);
    expect(channel.maxBufferedAmount).toBeLessThanOrEqual(256 * 1024);
  });

  it('pauses on the high water mark, not on the threshold', async () => {
    const channel = new BrowserLikeChannel();

    await sendFile(channel, new Blob([bytesOfSize(1024 * 1024)]), { highWaterMark: 256 * 1024 });

    // The threshold has to sit below the pause point, or there is no
    // downward crossing to report.
    expect(channel.bufferedAmountLowThreshold).toBeLessThan(256 * 1024);
  });

  it('gives up when the channel closes while the sender is waiting for room', async () => {
    const channel = new BrowserLikeChannel();
    // The link goes quiet, so the buffer never drains and the sender is
    // stuck waiting for room. The other side then goes away.
    channel.autoDrain = false;
    const file = new Blob([bytesOfSize(1024 * 1024)]);

    const sending = sendFile(channel, file, { highWaterMark: 256 * 1024 });
    setTimeout(() => channel.close(), 10);

    await expect(sending).rejects.toThrow(/closed/);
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
