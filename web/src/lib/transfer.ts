import {
  BACKPRESSURE_HIGH_WATER_BYTES,
  CHUNK_SIZE,
  decodeChunkFrame,
  encodeChunkFrame,
} from '@easydrop/shared';
import { sha256, treeDigest } from './crypto.ts';
import type { DataChannelLike } from './webrtc.ts';

export type { DataChannelLike };

export interface Manifest {
  name: string;
  size: number;
  mime: string;
  chunks: number;
}

export interface TransferProgress {
  received: number;
  total: number;
  /** 0 to 100, whole numbers, reaching 100 exactly once. */
  percent: number;
}

export interface SendResult {
  /** The SHA-256 tree digest of the file that was sent. */
  digest: string;
  bytes: number;
  chunks: number;
}

export interface TransferResult {
  manifest: Manifest;
  blob: Blob;
  /** The digest computed from the bytes that actually arrived. */
  digest: string;
  /** The digest the sender claimed. */
  reportedDigest: string | null;
  /** True when nothing was missing and the digests agree. */
  complete: boolean;
  /** Chunk indexes that never arrived. */
  missingChunks: number[];
}

export interface SendOptions {
  chunkSize?: number;
  /** Pause sending above this many buffered bytes. */
  highWaterMark?: number;
  name?: string;
  mime?: string;
  onProgress?: (progress: TransferProgress) => void;
}

export interface ReceiveOptions {
  onProgress?: (progress: TransferProgress) => void;
  /** Give up if nothing arrives for this long. */
  stallTimeoutMs?: number;
  /** Abort the transfer, for example when the other side disappears. */
  signal?: AbortSignal;
}

/** How long the receiver waits for the next chunk before giving up. */
export const DEFAULT_STALL_TIMEOUT_MS = 30_000;

/** Split a file into chunks of at most `chunkSize` bytes. */
export async function* chunkFile(
  file: Blob,
  chunkSize: number = CHUNK_SIZE,
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  let offset = 0;
  while (offset < file.size) {
    const slice = file.slice(offset, Math.min(offset + chunkSize, file.size));
    yield new Uint8Array(await slice.arrayBuffer());
    offset += chunkSize;
  }
}

/**
 * Send a file over a data channel: manifest first, then the chunks, then the
 * digest. The sending side never waits for the whole file to be read, and the
 * browser's send buffer never grows past the high water mark.
 */
export async function sendFile(
  channel: DataChannelLike,
  file: Blob,
  options: SendOptions = {},
): Promise<SendResult> {
  const chunkSize = options.chunkSize ?? CHUNK_SIZE;
  const highWaterMark = options.highWaterMark ?? BACKPRESSURE_HIGH_WATER_BYTES;
  const chunkCount = Math.ceil(file.size / chunkSize);

  // The buffer must have drained to this point before the next chunk fits.
  // It is also the level the browser reports on, so it has to sit *below*
  // the pause point — see `waitForRoom`.
  const resumeAt = Math.max(1, highWaterMark - chunkSize);
  channel.bufferedAmountLowThreshold = resumeAt;

  const manifest: Manifest = {
    name: options.name ?? 'file',
    size: file.size,
    mime: options.mime ?? file.type ?? 'application/octet-stream',
    chunks: chunkCount,
  };
  channel.send(JSON.stringify({ t: 'manifest', ...manifest }));

  const digests: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  let index = 0;

  for await (const chunk of chunkFile(file, chunkSize)) {
    if (channel.readyState !== 'open') {
      throw new Error('the data channel closed while sending');
    }
    await waitForRoom(channel, resumeAt);
    channel.send(encodeChunkFrame(index, chunk));
    digests.push(await sha256(chunk));
    bytes += chunk.length;
    index += 1;
    options.onProgress?.({
      received: bytes,
      total: file.size,
      percent: file.size === 0 ? 100 : Math.floor((bytes / file.size) * 100),
    });
  }

  const digest = await treeDigest(digests);
  channel.send(JSON.stringify({ t: 'done', digest }));

  return { digest, bytes, chunks: index };
}

/**
 * Receive a file that was sent with `sendFile`. Resolves when the `done`
 * message arrives. A missing chunk or a digest mismatch is reported, never
 * silently ignored.
 */
export function receiveTransfer(
  channel: DataChannelLike,
  options: ReceiveOptions = {},
): Promise<TransferResult> {
  return new Promise<TransferResult>((resolve, reject) => {
    const parts = new Map<number, Uint8Array<ArrayBuffer>>();
    const digests = new Map<number, Uint8Array<ArrayBuffer>>();
    const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS;
    let manifest: Manifest | null = null;
    let received = 0;
    let chain: Promise<void> = Promise.resolve();

    // If the other side disappears mid-transfer, nothing arrives and the
    // transfer would hang forever. This turns that into a clear error.
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    const clearStallTimer = () => {
      if (stallTimer !== undefined) {
        clearTimeout(stallTimer);
        stallTimer = undefined;
      }
    };
    const armStallTimer = () => {
      clearStallTimer();
      stallTimer = setTimeout(() => {
        reject(new Error('the transfer stalled — the other side stopped sending'));
      }, stallTimeoutMs);
    };
    armStallTimer();

    options.signal?.addEventListener('abort', () => {
      clearStallTimer();
      const reason = options.signal?.reason;
      reject(
        new Error(
          reason instanceof Error ? reason.message : 'the other side left before the file arrived',
        ),
      );
    });

    const handleMessage = async (data: unknown): Promise<void> => {
      armStallTimer();
      if (typeof data === 'string') {
        const message = JSON.parse(data) as { t: string; digest?: string; reason?: string };

        if (message.t === 'manifest') {
          const parsed = JSON.parse(data) as Manifest & { t: string };
          manifest = {
            name: parsed.name,
            size: parsed.size,
            mime: parsed.mime,
            chunks: parsed.chunks,
          };
          return;
        }

        if (message.t === 'abort') {
          clearStallTimer();
          reject(new Error(message.reason ?? 'the sender aborted the transfer'));
          return;
        }

        if (message.t === 'done') {
          const expectedChunks = manifest?.chunks ?? parts.size;
          const missingChunks: number[] = [];
          for (let i = 0; i < expectedChunks; i += 1) {
            if (!parts.has(i)) missingChunks.push(i);
          }

          const ordered: Uint8Array<ArrayBuffer>[] = [];
          const orderedDigests: Uint8Array<ArrayBuffer>[] = [];
          for (let i = 0; i < expectedChunks; i += 1) {
            const part = parts.get(i);
            const digest = digests.get(i);
            if (part && digest) {
              ordered.push(part);
              orderedDigests.push(digest);
            }
          }

          const digest = await treeDigest(orderedDigests);
          const blob = new Blob(ordered, { type: manifest?.mime ?? 'application/octet-stream' });
          clearStallTimer();

          resolve({
            manifest: manifest ?? { name: 'file', size: received, mime: 'application/octet-stream', chunks: 0 },
            blob,
            digest,
            reportedDigest: message.digest ?? null,
            complete: missingChunks.length === 0 && digest === message.digest,
            missingChunks,
          });
        }
        return;
      }

      if (data instanceof ArrayBuffer) {
        const frame = decodeChunkFrame(new Uint8Array(data));
        if (parts.has(frame.index)) return;
        parts.set(frame.index, frame.data);
        digests.set(frame.index, await sha256(frame.data));
        received += frame.data.length;
        const total = manifest?.size ?? 0;
        options.onProgress?.({
          received,
          total,
          percent: total === 0 ? 100 : Math.min(100, Math.floor((received / total) * 100)),
        });
      }
    };

    channel.addEventListener('message', (event) => {
      const data = (event as { data: unknown }).data;
      chain = chain.then(() => handleMessage(data)).catch((error: unknown) => reject(error));
    });
  });
}

/**
 * Wait until the browser's send buffer has room for another chunk.
 *
 * Two numbers matter here and they must not be the same one.
 *
 * `resumeAt` is the level the buffer has to drain to before the next chunk
 * fits. The browser's `bufferedamountlow` event is the signal for that, and
 * a browser only raises it when the buffer *decreases past*
 * `bufferedAmountLowThreshold`. So the threshold has to sit at or below
 * `resumeAt`: if it sits above, the buffer can be waiting for room while
 * already being below the threshold, there is no downward crossing left to
 * report, and the event never arrives. The transfer then hangs forever with
 * no error and no progress — the worst possible failure.
 *
 * `bufferedAmountLowThreshold` is therefore set to `resumeAt` by the
 * caller, once, before the first chunk goes out.
 */
async function waitForRoom(channel: DataChannelLike, resumeAt: number): Promise<void> {
  while (channel.bufferedAmount > resumeAt) {
    if (channel.readyState !== 'open') {
      throw new Error('the data channel closed while sending');
    }
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        channel.removeEventListener('bufferedamountlow', onLow);
        channel.removeEventListener('close', onClose);
      };
      const onLow = () => {
        cleanup();
        resolve();
      };
      // The other side can go away while the buffer is full. Without this
      // the sender would wait for an event that can never arrive.
      const onClose = () => {
        cleanup();
        reject(new Error('the data channel closed while sending'));
      };
      channel.addEventListener('bufferedamountlow', onLow);
      channel.addEventListener('close', onClose);
    });
  }
}
