/** Chunk size for the WebRTC data channel, in bytes. */
export const CHUNK_SIZE = 16 * 1024;

/** Bytes in the chunk frame header: a 4 byte big-endian chunk index. */
export const CHUNK_FRAME_HEADER_BYTES = 4;

/**
 * Pause sending above this many buffered bytes and resume once the buffer
 * drops back to it. One number for both, so `bufferedamountlow` can never
 * fire before we are waiting for it.
 */
export const BACKPRESSURE_HIGH_WATER_BYTES = 256 * 1024;

export const SESSION_CODE_LEN = 6;

/** No I, O, 0 or 1 — codes get read aloud and typed by hand. */
export const SESSION_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const PBKDF2_ITERATIONS = 600_000;

export const KEY_BITS = 256;

export const NONCE_BYTES = 12;

export const TAG_BYTES = 16;

export const TURN_CRED_TTL_SEC = 3600;

export const EXPIRY_OPTIONS_SEC = [30, 300, 3600] as const;

export const MAX_PEERS_DEFAULT = 10;

export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

export const RELAY_DISK_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;

export const CHECK_WORD_COUNT = 3;

export const CHECK_WORDLIST_SIZE = 256;

export const HEARTBEAT_MS = 3000;

export const SESSION_SWEEP_MS = 30_000;
