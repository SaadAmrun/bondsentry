/**
 * The small slice of Ethereum ABI encoding/decoding BondSentry needs for
 * read-only eth_call probes: function selectors, uint256/address arguments,
 * and decoding words, addresses, booleans and strings out of return data.
 */
import { bytesToHex, hexToBytes, keccak256 } from "./keccak.js";
import { toChecksumAddress } from "./address.js";

/** 4-byte function selector, e.g. selector("owner()") === "0x8da5cb5b". */
export function selector(signature: string): string {
  return "0x" + bytesToHex(keccak256(new TextEncoder().encode(signature)).slice(0, 4));
}

export function encodeUint256(value: bigint | number): string {
  const v = BigInt(value);
  if (v < 0n || v >= 1n << 256n) throw new Error(`uint256 out of range: ${value}`);
  return v.toString(16).padStart(64, "0");
}

export function encodeAddress(address: string): string {
  return toChecksumAddress(address).slice(2).toLowerCase().padStart(64, "0");
}

/** Encode a call with only uint256/address arguments (all probes BondSentry makes). */
export function encodeCall(signature: string, args: ReadonlyArray<bigint | number | string>): string {
  let data = selector(signature);
  for (const arg of args) {
    data += typeof arg === "string" ? encodeAddress(arg) : encodeUint256(arg);
  }
  return data;
}

/** Split return data into 32-byte words (hex, no 0x). */
export function words(returnData: string): string[] {
  const clean = returnData.startsWith("0x") ? returnData.slice(2) : returnData;
  if (clean.length % 64 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error(`return data is not word-aligned: ${returnData.slice(0, 66)}`);
  }
  const out: string[] = [];
  for (let i = 0; i < clean.length; i += 64) out.push(clean.slice(i, i + 64).toLowerCase());
  return out;
}

export function wordToBigint(word: string): bigint {
  return BigInt("0x" + word);
}

export function wordToAddress(word: string): string {
  return toChecksumAddress("0x" + word.slice(24));
}

export function wordToBoolean(word: string): boolean {
  return wordToBigint(word) !== 0n;
}

export function wordToBytes32(word: string): string {
  return "0x" + word.toLowerCase();
}

/**
 * Decode an ABI string located at byte offset `offsetBytes` inside return
 * data (the offset stored in a head word). Throws on malformed data so
 * callers can record the probe as failed evidence instead of crashing.
 */
export function decodeStringAt(returnData: string, offsetBytes: number): string {
  const bytes = hexToBytes(returnData);
  if (offsetBytes < 0 || offsetBytes + 32 > bytes.length) throw new Error("string offset out of bounds");
  let length = 0n;
  for (let i = 0; i < 32; i++) length = (length << 8n) | BigInt(bytes[offsetBytes + i]!);
  if (length > BigInt(bytes.length)) throw new Error("string length out of bounds");
  const start = offsetBytes + 32;
  const end = start + Number(length);
  if (end > bytes.length) throw new Error("string body out of bounds");
  return new TextDecoder().decode(bytes.slice(start, end));
}

/** Decode a top-level ABI string return value (offset word + length + body). */
export function decodeString(returnData: string): string {
  const head = words(returnData);
  if (head.length === 0) throw new Error("empty return data");
  return decodeStringAt(returnData, Number(wordToBigint(head[0]!)));
}
