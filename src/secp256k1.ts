/**
 * Minimal secp256k1 arithmetic (BigInt) used only to sign BondSentry reports
 * with the agent wallet key and to recover/verify those signatures.
 * Deterministic RFC 6979 nonces via HMAC-SHA256 from node:crypto.
 * This is report signing, not transaction signing: BondSentry never sends
 * transactions itself (the Elyra SDK does that in the agent entry point).
 */
import { createHmac } from "node:crypto";
import { bytesToHex, hexToBytes, keccak256 } from "./keccak.js";
import { toChecksumAddress } from "./address.js";

const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G: readonly [bigint, bigint] = [
  0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
];

type Point = readonly [bigint, bigint] | null;

function mod(a: bigint, m: bigint = P): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modInverse(a: bigint, m: bigint): bigint {
  let [oldR, r] = [mod(a, m), m];
  let [oldS, s] = [1n, 0n];
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
  }
  if (oldR !== 1n) throw new Error("value is not invertible");
  return mod(oldS, m);
}

function modPow(base: bigint, exponent: bigint, m: bigint): bigint {
  let result = 1n;
  let b = mod(base, m);
  let e = exponent;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

function pointAdd(a: Point, b: Point): Point {
  if (a === null) return b;
  if (b === null) return a;
  const [x1, y1] = a;
  const [x2, y2] = b;
  let slope: bigint;
  if (x1 === x2) {
    if (mod(y1 + y2) === 0n) return null;
    slope = mod(3n * x1 * x1 * modInverse(2n * y1, P));
  } else {
    slope = mod((y2 - y1) * modInverse(x2 - x1, P));
  }
  const x3 = mod(slope * slope - x1 - x2);
  const y3 = mod(slope * (x1 - x3) - y1);
  return [x3, y3];
}

function pointMultiply(scalar: bigint, point: Point = G): Point {
  let k = mod(scalar, N);
  let result: Point = null;
  let addend: Point = point;
  while (k > 0n) {
    if (k & 1n) result = pointAdd(result, addend);
    addend = pointAdd(addend, addend);
    k >>= 1n;
  }
  return result;
}

function bigintTo32Bytes(value: bigint): Uint8Array {
  const hex = value.toString(16).padStart(64, "0");
  return hexToBytes(hex);
}

function bytesToBigint(bytes: Uint8Array): bigint {
  let out = 0n;
  for (const b of bytes) out = (out << 8n) | BigInt(b);
  return out;
}

export function parsePrivateKey(key: string): bigint {
  const clean = key.trim().startsWith("0x") ? key.trim().slice(2) : key.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) throw new Error("AGENT_KEY must be a 32-byte hex private key");
  const value = BigInt("0x" + clean);
  if (value === 0n || value >= N) throw new Error("AGENT_KEY is outside the secp256k1 range");
  return value;
}

/** Ethereum address controlled by a private key. */
export function addressFromPrivateKey(key: string): string {
  const point = pointMultiply(parsePrivateKey(key));
  if (point === null) throw new Error("invalid private key");
  const publicKey = new Uint8Array(64);
  publicKey.set(bigintTo32Bytes(point[0]), 0);
  publicKey.set(bigintTo32Bytes(point[1]), 32);
  return toChecksumAddress("0x" + bytesToHex(keccak256(publicKey).slice(12)));
}

function hmac(key: Uint8Array, data: Uint8Array): Uint8Array {
  return new Uint8Array(createHmac("sha256", key).update(data).digest());
}

/** RFC 6979 deterministic nonce generation for secp256k1/SHA-256. */
function deterministicNonce(privateKey: bigint, messageHash: Uint8Array): bigint {
  const keyBytes = bigintTo32Bytes(privateKey);
  const hashReduced = bigintTo32Bytes(mod(bytesToBigint(messageHash), N));
  let v: Uint8Array = new Uint8Array(32).fill(0x01);
  let k: Uint8Array = new Uint8Array(32).fill(0x00);
  const join = (...parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.length;
    }
    return out;
  };
  k = hmac(k, join(v, new Uint8Array([0x00]), keyBytes, hashReduced));
  v = hmac(k, v);
  k = hmac(k, join(v, new Uint8Array([0x01]), keyBytes, hashReduced));
  v = hmac(k, v);
  for (;;) {
    v = hmac(k, v);
    const candidate = bytesToBigint(v);
    if (candidate >= 1n && candidate < N) return candidate;
    k = hmac(k, join(v, new Uint8Array([0x00])));
    v = hmac(k, v);
  }
}

export interface Signature {
  r: string;
  s: string;
  v: number;
  /** 65-byte r||s||v hex, Ethereum convention. */
  serialized: string;
}

/** Sign a 32-byte hash. Low-s normalized (EIP-2), v is 27 or 28. */
export function signHash(privateKeyHex: string, messageHash: Uint8Array): Signature {
  if (messageHash.length !== 32) throw new Error("messageHash must be 32 bytes");
  const d = parsePrivateKey(privateKeyHex);
  const z = bytesToBigint(messageHash);
  const nonce = deterministicNonce(d, messageHash);
  const point = pointMultiply(nonce);
  if (point === null) throw new Error("signing failed: nonce point at infinity");
  const r = mod(point[0], N);
  let s = mod(modInverse(nonce, N) * (z + r * d), N);
  let recovery = Number(point[1] & 1n) | (point[0] >= N ? 2 : 0);
  if (s > N / 2n) {
    s = N - s;
    recovery ^= 1;
  }
  const v = 27 + recovery;
  const serialized =
    "0x" + bytesToHex(bigintTo32Bytes(r)) + bytesToHex(bigintTo32Bytes(s)) + v.toString(16).padStart(2, "0");
  return { r: "0x" + bytesToHex(bigintTo32Bytes(r)), s: "0x" + bytesToHex(bigintTo32Bytes(s)), v, serialized };
}

/**
 * Ethereum personal_sign digest for a message:
 * keccak256("\x19Ethereum Signed Message:\n" + len + message).
 */
export function personalSignDigest(message: string): Uint8Array {
  const body = new TextEncoder().encode(message);
  const prefix = new TextEncoder().encode(`\x19Ethereum Signed Message:\n${body.length}`);
  const joined = new Uint8Array(prefix.length + body.length);
  joined.set(prefix);
  joined.set(body, prefix.length);
  return keccak256(joined);
}

export function signMessage(privateKeyHex: string, message: string): Signature {
  return signHash(privateKeyHex, personalSignDigest(message));
}

/** Recover the signer address from a personal_sign signature over `message`. */
export function recoverMessageSigner(message: string, serializedSignature: string): string {
  const bytes = hexToBytes(serializedSignature);
  if (bytes.length !== 65) throw new Error("signature must be 65 bytes");
  const r = bytesToBigint(bytes.slice(0, 32));
  const s = bytesToBigint(bytes.slice(32, 64));
  const v = bytes[64]!;
  const recovery = v >= 27 ? v - 27 : v;
  if (r === 0n || r >= N || s === 0n || s >= N || recovery > 3) throw new Error("invalid signature values");
  const x = r + BigInt(recovery >> 1) * N;
  if (x >= P) throw new Error("invalid signature: x out of field");
  const ySquared = mod(modPow(x, 3n, P) + 7n);
  let y = modPow(ySquared, (P + 1n) / 4n, P);
  if (mod(y * y) !== ySquared) throw new Error("invalid signature: no curve point");
  if (Number(y & 1n) !== (recovery & 1)) y = P - y;
  const z = bytesToBigint(personalSignDigest(message));
  // Q = r^-1 (s*R - z*G)
  const rInverse = modInverse(r, N);
  const sR = pointMultiply(s, [x, y]);
  const zG = pointMultiply(mod(-z, N));
  const q = pointMultiply(rInverse, pointAdd(sR, zG));
  if (q === null) throw new Error("invalid signature: recovered point at infinity");
  const publicKey = new Uint8Array(64);
  publicKey.set(bigintTo32Bytes(q[0]), 0);
  publicKey.set(bigintTo32Bytes(q[1]), 32);
  return toChecksumAddress("0x" + bytesToHex(keccak256(publicKey).slice(12)));
}
