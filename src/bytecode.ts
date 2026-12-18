/**
 * Bytecode inspection: account classification (EOA / contract / EIP-7702
 * delegation), EIP-1967 proxy slots, and an opcode walk that skips PUSH
 * immediates so embedded data is never mistaken for executable opcodes.
 */
import { hexToBytes, keccak256Hex } from "./keccak.js";
import { toChecksumAddress } from "./address.js";

// EIP-1967 storage slots: keccak256("eip1967.proxy.implementation") - 1, etc.
export const EIP1967_IMPLEMENTATION_SLOT =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
export const EIP1967_ADMIN_SLOT =
  "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";
export const EIP1967_BEACON_SLOT =
  "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";

export type AccountKind = "eoa" | "contract" | "eip7702-delegated";

export interface BytecodeAnalysis {
  kind: AccountKind;
  /** Runtime code size in bytes (0 for an EOA). */
  sizeBytes: number;
  /** keccak256 of the runtime code, or null for an EOA. */
  codeHash: string | null;
  /** For EIP-7702 accounts: the address this account delegates execution to. */
  delegationTarget: string | null;
  opcodes: {
    delegatecall: boolean;
    callcode: boolean;
    selfdestruct: boolean;
    create2: boolean;
    /** Distinct opcode count, a rough complexity signal. */
    distinct: number;
  };
}

/**
 * Walk executable opcodes. PUSH1..PUSH32 (0x60..0x7f) carry immediate bytes
 * that must be skipped; everything else is one byte.
 */
export function scanOpcodes(code: Uint8Array): BytecodeAnalysis["opcodes"] {
  const seen = new Set<number>();
  let delegatecall = false;
  let callcode = false;
  let selfdestruct = false;
  let create2 = false;
  let i = 0;
  while (i < code.length) {
    const opcode = code[i]!;
    seen.add(opcode);
    if (opcode === 0xf4) delegatecall = true;
    else if (opcode === 0xf2) callcode = true;
    else if (opcode === 0xff) selfdestruct = true;
    else if (opcode === 0xf5) create2 = true;
    i += opcode >= 0x60 && opcode <= 0x7f ? 1 + (opcode - 0x5f) : 1;
  }
  return { delegatecall, callcode, selfdestruct, create2, distinct: seen.size };
}

export function analyzeBytecode(codeHex: string): BytecodeAnalysis {
  const code = hexToBytes(codeHex);
  if (code.length === 0) {
    return {
      kind: "eoa",
      sizeBytes: 0,
      codeHash: null,
      delegationTarget: null,
      opcodes: { delegatecall: false, callcode: false, selfdestruct: false, create2: false, distinct: 0 },
    };
  }
  // EIP-7702 delegation designator: 0xef0100 || 20-byte target address.
  if (code.length === 23 && code[0] === 0xef && code[1] === 0x01 && code[2] === 0x00) {
    const target = toChecksumAddress("0x" + Array.from(code.slice(3), (b) => b.toString(16).padStart(2, "0")).join(""));
    return {
      kind: "eip7702-delegated",
      sizeBytes: code.length,
      codeHash: keccak256Hex(code),
      delegationTarget: target,
      opcodes: { delegatecall: false, callcode: false, selfdestruct: false, create2: false, distinct: 0 },
    };
  }
  return {
    kind: "contract",
    sizeBytes: code.length,
    codeHash: keccak256Hex(code),
    delegationTarget: null,
    opcodes: scanOpcodes(code),
  };
}

/** Extract an address from a 32-byte storage slot value, or null when zero. */
export function addressFromSlot(slotValue: string): string | null {
  const clean = slotValue.startsWith("0x") ? slotValue.slice(2) : slotValue;
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) return null;
  const addressPart = clean.slice(24);
  if (/^0+$/.test(addressPart)) return null;
  return toChecksumAddress("0x" + addressPart);
}
