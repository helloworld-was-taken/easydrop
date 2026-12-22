import { CHUNK_FRAME_HEADER_BYTES } from './constants.ts';

/** Thrown when a peer sends something that does not match the wire format. */
export class ProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProtocolError';
  }
}

export type Mode = 'direct' | 'broadcast' | 'private';

export type ErrorCode =
  | 'SESSION_NOT_FOUND'
  | 'SESSION_EXPIRED'
  | 'SESSION_REVOKED'
  | 'BAD_PROOF'
  | 'PEER_LIMIT'
  | 'RATE_LIMITED'
  | 'RELAY_DISABLED'
  | 'QUOTA_EXCEEDED'
  | 'BAD_REQUEST';

/**
 * Socket.io envelope. The server routes on `t` and never looks inside the
 * payload. From Phase 3 on, every payload is an AES-GCM ciphertext.
 */
export type Envelope =
  | { t: 'session:create'; code: string; secretHash: string; mode: Mode; expiresInSec: number }
  | { t: 'session:join'; code: string; secretHash: string }
  | { t: 'signal'; to: string; payload: string }
  | { t: 'peer:approve'; peerId: string; ok: boolean }
  | { t: 'peer:kick'; peerId: string }
  | { t: 'session:expired' }
  | { t: 'session:revoked' }
  | { t: 'error'; code: ErrorCode; message: string };

/** Messages that travel over the WebRTC data channel, never over the server. */
export type WireMessage =
  | { t: 'manifest'; name: string; size: number; mime: string; chunks: number }
  | { t: 'chunk'; i: number; data: ArrayBuffer }
  | { t: 'done'; digest: string }
  | { t: 'abort'; reason: string };

/** A decoded chunk frame: the index and the bytes that followed it. */
export interface ChunkFrame {
  index: number;
  data: Uint8Array<ArrayBuffer>;
}

/**
 * ICE candidate as it travels over the wire. Typed here instead of using the
 * DOM type, so the shared package stays free of browser types.
 */
export interface IceCandidatePayload {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

/**
 * What peers exchange to set up the data channel. In Phase 3 the whole
 * payload is wrapped in an AES-GCM ciphertext before it leaves the browser,
 * which is why the shape has to stay stable.
 */
export type SignalPayload =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | { kind: 'ice'; candidate: IceCandidatePayload };

/**
 * Frame one chunk for the data channel: 4 byte big-endian index, then bytes.
 * The index travels in the clear so the receiver can spot gaps and reordering.
 */
export function encodeChunkFrame(index: number, data: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(index) || index < 0) {
    throw new ProtocolError(`chunk index must be a non-negative integer, got ${index}`);
  }
  if (index > 0xffffffff) {
    throw new ProtocolError(`chunk index ${index} does not fit in 4 bytes`);
  }

  const frame = new Uint8Array(CHUNK_FRAME_HEADER_BYTES + data.length);
  new DataView(frame.buffer).setUint32(0, index, false);
  frame.set(data, CHUNK_FRAME_HEADER_BYTES);
  return frame;
}

/** Undo `encodeChunkFrame`. */
export function decodeChunkFrame(frame: ArrayBuffer | Uint8Array<ArrayBuffer>): ChunkFrame {
  const bytes = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
  if (bytes.length < CHUNK_FRAME_HEADER_BYTES) {
    throw new ProtocolError(
      `chunk frame is ${bytes.length} bytes, shorter than the ${CHUNK_FRAME_HEADER_BYTES} byte header`,
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const index = view.getUint32(0, false);
  return { index, data: bytes.subarray(CHUNK_FRAME_HEADER_BYTES) };
}
