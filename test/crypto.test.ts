import assert from "node:assert/strict";
import { test } from "node:test";
import { keccak256Hex } from "../src/keccak.js";
import { toChecksumAddress, isAddress, extractAddress } from "../src/address.js";
import { selector, encodeCall, decodeString } from "../src/abi.js";
import { addressFromPrivateKey, signMessage, recoverMessageSigner } from "../src/secp256k1.js";

test("keccak256 of empty input matches the known vector", () => {
  assert.equal(
    keccak256Hex(""),
    "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470",
  );
});

test("keccak256 of 'abc' matches the known vector", () => {
  assert.equal(
    keccak256Hex("abc"),
    "0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45",
  );
});

test("EIP-55 checksum vectors", () => {
  assert.equal(
    toChecksumAddress("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed"),
    "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
  );
  assert.equal(
    toChecksumAddress("0xde0b295669a9fd93d5f28d9ec85e40f4cb697bae"),
    "0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe",
  );
  assert.equal(
    toChecksumAddress("0x52908400098527886E0F7030069857D2E4169EE7"),
    "0x52908400098527886E0F7030069857D2E4169EE7",
  );
});

test("mixed-case address with a bad checksum is rejected", () => {
  assert.throws(() => toChecksumAddress("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD"), /checksum/);
});

test("invalid addresses are rejected and isAddress agrees", () => {
  assert.equal(isAddress("0x123"), false);
  assert.equal(isAddress("0x" + "a".repeat(40)), true);
  assert.throws(() => toChecksumAddress("not-an-address"), /invalid/);
});

test("extractAddress finds an address in free text", () => {
  const found = extractAddress("please check 0xde0b295669a9fd93d5f28d9ec85e40f4cb697bae before paying");
  assert.equal(found, "0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe");
  assert.equal(extractAddress("no address here"), null);
});

test("function selectors match well-known values", () => {
  assert.equal(selector("owner()"), "0x8da5cb5b");
  assert.equal(selector("totalSupply()"), "0x18160ddd");
  assert.equal(selector("balanceOf(address)"), "0x70a08231");
});

test("encodeCall pads uint256 and address arguments", () => {
  const data = encodeCall("bondOf(uint256)", [42n]);
  assert.equal(data.length, 2 + 8 + 64);
  assert.ok(data.endsWith("2a".padStart(64, "0")));
  const withAddress = encodeCall("balanceOf(address)", ["0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe"]);
  assert.ok(withAddress.endsWith("de0b295669a9fd93d5f28d9ec85e40f4cb697bae".padStart(64, "0")));
});

test("decodeString reads an ABI string return", () => {
  // offset=32, length=4, "tELY" padded
  const data =
    "0x" +
    (32).toString(16).padStart(64, "0") +
    (4).toString(16).padStart(64, "0") +
    Buffer.from("tELY").toString("hex").padEnd(64, "0");
  assert.equal(decodeString(data), "tELY");
});

test("private key 1 controls the well-known address", () => {
  assert.equal(
    addressFromPrivateKey("0x" + "0".repeat(63) + "1"),
    "0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf",
  );
});

test("signMessage is deterministic and recoverable", () => {
  const key = "0x" + "11".repeat(32);
  const first = signMessage(key, "BondSentry report 0xabc");
  const second = signMessage(key, "BondSentry report 0xabc");
  assert.equal(first.serialized, second.serialized);
  assert.equal(first.serialized.length, 132);
  assert.ok(first.v === 27 || first.v === 28);
  assert.equal(recoverMessageSigner("BondSentry report 0xabc", first.serialized), addressFromPrivateKey(key));
});

test("a signature does not verify for a different message", () => {
  const key = "0x" + "22".repeat(32);
  const signature = signMessage(key, "original");
  assert.notEqual(recoverMessageSigner("tampered", signature.serialized), addressFromPrivateKey(key));
});

test("invalid private keys are rejected", () => {
  assert.throws(() => addressFromPrivateKey("0x1234"), /32-byte/);
  assert.throws(() => addressFromPrivateKey("0x" + "0".repeat(64)), /range/);
});
