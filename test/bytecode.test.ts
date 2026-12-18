import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeBytecode, scanOpcodes, addressFromSlot } from "../src/bytecode.js";
import { hexToBytes } from "../src/keccak.js";

test("empty code is an EOA", () => {
  const result = analyzeBytecode("0x");
  assert.equal(result.kind, "eoa");
  assert.equal(result.sizeBytes, 0);
  assert.equal(result.codeHash, null);
});

test("EIP-7702 delegation designator is detected with its target", () => {
  const target = "de0b295669a9fd93d5f28d9ec85e40f4cb697bae";
  const result = analyzeBytecode("0xef0100" + target);
  assert.equal(result.kind, "eip7702-delegated");
  assert.equal(result.delegationTarget, "0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe");
  assert.equal(result.sizeBytes, 23);
});

test("ordinary code is a contract with a hash", () => {
  const result = analyzeBytecode("0x6080604052");
  assert.equal(result.kind, "contract");
  assert.ok(result.codeHash?.startsWith("0x"));
  assert.equal(result.codeHash?.length, 66);
});

test("opcode scan skips PUSH immediates", () => {
  // PUSH2 0xf4ff (data contains DELEGATECALL/SELFDESTRUCT bytes), then STOP.
  const scanned = scanOpcodes(hexToBytes("0x61f4ff00"));
  assert.equal(scanned.delegatecall, false);
  assert.equal(scanned.selfdestruct, false);
});

test("opcode scan finds real DELEGATECALL, CREATE2 and SELFDESTRUCT", () => {
  const scanned = scanOpcodes(hexToBytes("0xf4f5ff"));
  assert.equal(scanned.delegatecall, true);
  assert.equal(scanned.create2, true);
  assert.equal(scanned.selfdestruct, true);
  assert.equal(scanned.distinct, 3);
});

test("addressFromSlot extracts and checksums, zero slot is null", () => {
  const slot = "0x" + "0".repeat(24) + "de0b295669a9fd93d5f28d9ec85e40f4cb697bae";
  assert.equal(addressFromSlot(slot), "0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe");
  assert.equal(addressFromSlot("0x" + "0".repeat(64)), null);
  assert.equal(addressFromSlot("0x1234"), null);
});
