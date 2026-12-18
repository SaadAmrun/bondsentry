import { keccak256Hex } from "./keccak.js";

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function isAddress(value: string): boolean {
  return ADDRESS_RE.test(value.trim());
}

/**
 * Validate an address and return its EIP-55 checksummed form.
 * A mixed-case input must already carry a valid checksum; all-lowercase or
 * all-uppercase inputs are accepted and checksummed (they carry no checksum
 * information to verify).
 */
export function toChecksumAddress(value: string): string {
  const trimmed = value.trim();
  if (!isAddress(trimmed)) throw new Error(`invalid Ethereum address: ${value}`);
  const lower = trimmed.slice(2).toLowerCase();
  const hash = keccak256Hex(lower).slice(2);
  let out = "0x";
  for (let i = 0; i < 40; i++) {
    out += parseInt(hash[i]!, 16) >= 8 ? lower[i]!.toUpperCase() : lower[i]!;
  }
  const isMixedCase = /[a-f]/.test(trimmed.slice(2)) && /[A-F]/.test(trimmed.slice(2));
  if (isMixedCase && trimmed !== out) {
    throw new Error(`address checksum mismatch (EIP-55): ${value}`);
  }
  return out;
}

export function addressesEqual(a: string, b: string): boolean {
  return isAddress(a) && isAddress(b) && a.toLowerCase() === b.toLowerCase();
}

export function isZeroAddress(value: string): boolean {
  return addressesEqual(value, ZERO_ADDRESS);
}

/** Extract the first Ethereum address appearing in free text, if any. */
export function extractAddress(text: string): string | null {
  const match = text.match(/0x[0-9a-fA-F]{40}\b/);
  if (!match) return null;
  try {
    return toChecksumAddress(match[0]);
  } catch {
    return null;
  }
}
