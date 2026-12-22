/**
 * Every hash and every key in EasyDrop comes from the Web Crypto API.
 * No custom crypto, no `Math.random`, no libraries.
 */

/** Hash bytes with SHA-256 and return the raw 32 digest bytes. */
export async function sha256(data: Uint8Array<ArrayBuffer> | ArrayBuffer): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

/** Hash bytes with SHA-256 and return the digest as lowercase hex. */
export async function sha256Hex(data: Uint8Array<ArrayBuffer> | ArrayBuffer): Promise<string> {
  return toHex(await sha256(data));
}

/**
 * The digest of a whole file, built from the digests of its chunks.
 *
 * `crypto.subtle.digest` is one-shot, so hashing a 1 GB file in one go would
 * need 1 GB of memory. Instead every 16 KB chunk is hashed on its own and the
 * file digest is the hash of all the chunk digests put together.
 *
 * This is not the same number as `sha256sum file`. It is a real end-to-end
 * integrity check, and it never needs the whole file in memory.
 */
export async function treeDigest(chunkDigests: readonly Uint8Array<ArrayBuffer>[]): Promise<string> {
  const total = chunkDigests.reduce((sum, digest) => sum + digest.length, 0);
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const digest of chunkDigests) {
    combined.set(digest, offset);
    offset += digest.length;
  }
  return sha256Hex(combined);
}

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}
