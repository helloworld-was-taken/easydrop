import { describe, expect, it } from 'vitest';
import {
  CHUNK_FRAME_HEADER_BYTES,
  CHUNK_SIZE,
  ProtocolError,
  SESSION_CODE_ALPHABET,
  SESSION_CODE_LEN,
  decodeChunkFrame,
  encodeChunkFrame,
} from '../src/index.ts';

describe('constants', () => {
  it('chunks files at 16 KB', () => {
    expect(CHUNK_SIZE).toBe(16 * 1024);
  });

  it('uses a 6 character session code', () => {
    expect(SESSION_CODE_LEN).toBe(6);
  });

  it('uses an unambiguous alphabet of 32 characters', () => {
    expect(SESSION_CODE_ALPHABET).toHaveLength(32);
    for (const banned of ['I', 'O', '0', '1']) {
      expect(SESSION_CODE_ALPHABET).not.toContain(banned);
    }
  });

  it('uses a 4 byte chunk frame header', () => {
    expect(CHUNK_FRAME_HEADER_BYTES).toBe(4);
  });
});

describe('chunk framing', () => {
  it('round-trips the index and the bytes', () => {
    const data = new Uint8Array([1, 2, 3, 250, 0, 255]);
    const frame = encodeChunkFrame(7, data);

    expect(frame).toHaveLength(CHUNK_FRAME_HEADER_BYTES + data.length);

    const decoded = decodeChunkFrame(frame);
    expect(decoded.index).toBe(7);
    expect(Array.from(decoded.data)).toEqual(Array.from(data));
  });

  it('round-trips an empty payload', () => {
    const decoded = decodeChunkFrame(encodeChunkFrame(0, new Uint8Array(0)));
    expect(decoded.index).toBe(0);
    expect(decoded.data).toHaveLength(0);
  });

  it('rejects a frame shorter than the header', () => {
    expect(() => decodeChunkFrame(new Uint8Array(3))).toThrow(ProtocolError);
  });

  it('rejects an index that does not fit in 4 bytes', () => {
    expect(() => encodeChunkFrame(2 ** 32, new Uint8Array(1))).toThrow(ProtocolError);
  });

  it('rejects a negative index', () => {
    expect(() => encodeChunkFrame(-1, new Uint8Array(1))).toThrow(ProtocolError);
  });
});
