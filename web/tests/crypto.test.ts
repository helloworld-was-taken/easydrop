import { describe, expect, it } from 'vitest';
import { sha256Hex, treeDigest } from '../src/lib/crypto.ts';

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

const encoder = new TextEncoder();

describe('sha256Hex', () => {
  it('hashes the empty input', async () => {
    expect(await sha256Hex(new Uint8Array(0))).toBe(EMPTY_SHA256);
  });

  it('hashes "abc" the way every other SHA-256 does', async () => {
    expect(await sha256Hex(encoder.encode('abc'))).toBe(ABC_SHA256);
  });

  it('gives the same answer for the same bytes', async () => {
    const first = await sha256Hex(encoder.encode('easydrop'));
    const second = await sha256Hex(encoder.encode('easydrop'));
    expect(first).toBe(second);
  });

  it('gives different answers for different bytes', async () => {
    const first = await sha256Hex(encoder.encode('easydrop'));
    const second = await sha256Hex(encoder.encode('easydrop!'));
    expect(first).not.toBe(second);
  });
});

describe('treeDigest', () => {
  it('defines the digest of a file with no chunks as the hash of nothing', async () => {
    expect(await treeDigest([])).toBe(EMPTY_SHA256);
  });

  it('is the hash of the concatenated chunk digests', async () => {
    const chunkDigest = new Uint8Array([
      0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10,
      0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x20,
    ]);

    expect(await treeDigest([chunkDigest])).toBe(await sha256Hex(chunkDigest));
  });

  it('changes when any chunk digest changes', async () => {
    const one = new Uint8Array(32).fill(1);
    const two = new Uint8Array(32).fill(2);
    const other = new Uint8Array(32).fill(3);

    const first = await treeDigest([one, two]);
    const second = await treeDigest([one, other]);

    expect(first).not.toBe(second);
  });

  it('depends on the order of the chunks', async () => {
    const one = new Uint8Array(32).fill(1);
    const two = new Uint8Array(32).fill(2);

    expect(await treeDigest([one, two])).not.toBe(await treeDigest([two, one]));
  });
});
