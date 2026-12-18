/**
 * Keccak-256 (the original Keccak padding, as used by Ethereum — not NIST
 * SHA3-256). Implemented from the Keccak-f[1600] permutation so BondSentry
 * needs no runtime dependencies for address checksums, function selectors
 * and report hashes.
 */

const MASK_64 = (1n << 64n) - 1n;

const ROUND_CONSTANTS: readonly bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

// Rotation offsets r[x][y], flattened as r[x + 5*y].
const ROTATION: readonly number[] = [
  0, 1, 62, 28, 27,
  36, 44, 6, 55, 20,
  3, 10, 43, 25, 39,
  41, 45, 15, 21, 8,
  18, 2, 61, 56, 14,
];

function rotateLeft(value: bigint, shift: number): bigint {
  if (shift === 0) return value & MASK_64;
  const s = BigInt(shift);
  return ((value << s) | (value >> (64n - s))) & MASK_64;
}

function keccakF1600(state: bigint[]): void {
  for (let round = 0; round < 24; round++) {
    // Theta
    const c: bigint[] = new Array<bigint>(5);
    for (let x = 0; x < 5; x++) {
      c[x] = state[x]! ^ state[x + 5]! ^ state[x + 10]! ^ state[x + 15]! ^ state[x + 20]!;
    }
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5]! ^ rotateLeft(c[(x + 1) % 5]!, 1);
      for (let y = 0; y < 5; y++) state[x + 5 * y] = state[x + 5 * y]! ^ d;
    }
    // Rho and Pi
    const b: bigint[] = new Array<bigint>(25).fill(0n);
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        const newX = y;
        const newY = (2 * x + 3 * y) % 5;
        b[newX + 5 * newY] = rotateLeft(state[x + 5 * y]!, ROTATION[x + 5 * y]!);
      }
    }
    // Chi
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        state[x + 5 * y] =
          b[x + 5 * y]! ^ (~b[((x + 1) % 5) + 5 * y]! & b[((x + 2) % 5) + 5 * y]!);
      }
    }
    // Iota
    state[0] = state[0]! ^ ROUND_CONSTANTS[round]!;
    for (let i = 0; i < 25; i++) state[i] = state[i]! & MASK_64;
  }
}

const RATE_BYTES = 136; // 1088-bit rate for Keccak-256

/** Hash arbitrary bytes with Keccak-256, returning 32 raw bytes. */
export function keccak256(data: Uint8Array): Uint8Array {
  const state: bigint[] = new Array<bigint>(25).fill(0n);
  // pad10*1 with the Keccak domain suffix 0x01.
  const paddedLength = data.length + (RATE_BYTES - (data.length % RATE_BYTES));
  const padded = new Uint8Array(paddedLength);
  padded.set(data);
  padded[data.length] = 0x01;
  padded[paddedLength - 1] = padded[paddedLength - 1]! | 0x80;

  for (let offset = 0; offset < paddedLength; offset += RATE_BYTES) {
    for (let i = 0; i < RATE_BYTES; i++) {
      const lane = Math.floor(i / 8);
      state[lane] = state[lane]! ^ (BigInt(padded[offset + i]!) << BigInt(8 * (i % 8)));
    }
    keccakF1600(state);
  }

  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = Number((state[Math.floor(i / 8)]! >> BigInt(8 * (i % 8))) & 0xffn);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") || hex.startsWith("0X") ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error(`invalid hex string: ${hex.slice(0, 42)}`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Keccak-256 of UTF-8 text or raw bytes, as a 0x-prefixed hex string. */
export function keccak256Hex(data: string | Uint8Array): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return "0x" + bytesToHex(keccak256(bytes));
}
