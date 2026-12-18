import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTaskInput, parseAgentId, createTaskHandler } from "../src/handler.js";
import { parseArgs } from "../src/cli.js";
import { collectSnapshot, decodeAgentRegistration, formatEther } from "../src/checks.js";
import { getNetwork } from "../src/networks.js";
import { buildReport, canonicalJson, renderMarkdown, reportSigningMessage } from "../src/report.js";
import { RpcClient, type RpcTransport } from "../src/rpc.js";
import { selector } from "../src/abi.js";
import { recoverMessageSigner, addressFromPrivateKey } from "../src/secp256k1.js";

const OWNER = "0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe";
const REGISTRY = "0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724";
const BOND = "0x72114FC3a78Ff26981D9b65126e257B006359E29";

test("parseTaskInput reads wallet skill values", () => {
  const parsed = parseTaskInput({ skill: "wallet", values: { address: OWNER.toLowerCase() } });
  assert.equal(parsed.address, OWNER);
  assert.equal(parsed.agentId, null);
});

test("parseTaskInput extracts address and agent id from free text", () => {
  const parsed = parseTaskInput({
    skill: null,
    values: { task: `Check agent 42 owned by ${OWNER} before I release escrow` },
  });
  assert.equal(parsed.address, OWNER);
  assert.equal(parsed.agentId, 42n);
});

test("parseTaskInput rejects tasks without an address", () => {
  assert.throws(() => parseTaskInput({ values: { task: "hello" } }), /needs an Ethereum address/);
});

test("parseAgentId understands common phrasings", () => {
  assert.equal(parseAgentId("agentId: 7"), 7n);
  assert.equal(parseAgentId("agent #123 please"), 123n);
  assert.equal(parseAgentId("no id here"), null);
});

test("CLI argument parsing", () => {
  const options = parseArgs(["--address", OWNER, "--agent-id", "42", "--format", "json"]);
  assert.equal(options.address, OWNER);
  assert.equal(options.agentId, 42n);
  assert.equal(options.format, "json");
  assert.equal(parseArgs([OWNER]).address, OWNER);
  assert.throws(() => parseArgs([]), /--address is required/);
  assert.throws(() => parseArgs(["--address", OWNER, "--format", "yaml"]), /--format/);
});

test("formatEther handles whole, fractional and dust amounts", () => {
  assert.equal(formatEther(0n), "0");
  assert.equal(formatEther(10n ** 18n), "1");
  assert.equal(formatEther(15n * 10n ** 17n), "1.5");
  assert.equal(formatEther(1n), "0.000000000000000001");
});

test("canonicalJson sorts keys recursively", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
  assert.equal(canonicalJson({ a: [1, { z: 1, y: 2 }] }), '{"a":[1,{"y":2,"z":1}]}');
});

// ---- fake chain -----------------------------------------------------------

function word(value: bigint): string {
  return value.toString(16).padStart(64, "0");
}
function addressWord(address: string): string {
  return address.slice(2).toLowerCase().padStart(64, "0");
}
function stringTail(text: string): string {
  const hex = Buffer.from(text, "utf8").toString("hex");
  return word(BigInt(Buffer.byteLength(text))) + hex.padEnd(Math.ceil(hex.length / 64) * 64, "0");
}

/** ABI-encode getAgent's tuple return the way AgentRegistry does. */
function encodeAgentReturn(): string {
  const strings = ["BondSentry Test", "wallet:risk", "0.5 tUSDC/job", ""];
  const headWords = 9;
  let offset = headWords * 32;
  const tails: string[] = [];
  const offsets: number[] = [];
  for (const text of strings) {
    offsets.push(offset);
    const tail = stringTail(text);
    tails.push(tail);
    offset += tail.length / 2;
  }
  const tuple =
    addressWord(OWNER) +
    addressWord(OWNER) +
    word(1n) +
    word(1_700_000_000n) +
    "00".repeat(32) +
    offsets.map((o) => word(BigInt(o))).join("") +
    tails.join("");
  return "0x" + word(32n) + tuple;
}

function fakeTransport(): RpcTransport {
  const block = 12_000_000n;
  return async (method, params) => {
    switch (method) {
      case "eth_chainId":
        return "0xaa36a7"; // 11155111
      case "eth_blockNumber":
        return "0x" + block.toString(16);
      case "eth_getBlockByNumber":
        return {
          number: "0x" + block.toString(16),
          hash: "0x" + "ab".repeat(32),
          timestamp: "0x" + (1_800_000_000n).toString(16),
        };
      case "eth_getBalance":
        return "0x" + (2n * 10n ** 18n).toString(16);
      case "eth_getTransactionCount":
        return "0x32"; // 50
      case "eth_getCode":
        return "0x";
      case "eth_getStorageAt":
        return "0x" + "0".repeat(64);
      case "eth_call": {
        const call = params[0] as { to: string; data: string };
        const sel = call.data.slice(0, 10);
        if (call.to === REGISTRY && sel === selector("getAgent(uint256)")) return encodeAgentReturn();
        if (call.to === REGISTRY && sel === selector("reputationOf(uint256)"))
          return "0x" + word(25n) + word(0n) + word(0n) + word(0n);
        if (call.to === REGISTRY && sel === selector("timeoutsOf(uint256)")) return "0x" + word(0n);
        if (call.to === REGISTRY && sel === selector("isActive(uint256)")) return "0x" + word(1n);
        if (call.to === REGISTRY && sel === selector("isSuspended(uint256)")) return "0x" + word(0n);
        if (call.to === REGISTRY && sel === selector("badOutcomes(uint256)"))
          return "0x" + word(0n) + word(25n);
        if (call.to === BOND && sel === selector("bondOf(uint256)"))
          return "0x" + word(100n * 10n ** 18n);
        if (call.to === BOND && sel === selector("pendingOf(uint256)")) return "0x" + word(0n);
        if (call.to === BOND && sel === selector("unlockAt(uint256)")) return "0x" + word(0n);
        if (call.to === BOND && sel === selector("isVerified(uint256)")) return "0x" + word(1n);
        throw new Error("execution reverted");
      }
      default:
        throw new Error(`unexpected method ${method}`);
    }
  };
}

test("decodeAgentRegistration decodes the registry tuple", () => {
  const registration = decodeAgentRegistration(42n, encodeAgentReturn());
  assert.equal(registration.owner, OWNER);
  assert.equal(registration.name, "BondSentry Test");
  assert.equal(registration.services, "wallet:risk");
  assert.equal(registration.active, true);
});

test("collectSnapshot over a fake transport builds a full agent snapshot", async () => {
  const rpc = new RpcClient(fakeTransport());
  const snapshot = await collectSnapshot(rpc, getNetwork("sepolia"), { address: OWNER, agentId: 42n });
  assert.equal(snapshot.kind, "eoa");
  assert.equal(snapshot.agent.registration?.ok, true);
  assert.equal(snapshot.agent.bond?.isVerified, true);
  assert.equal(snapshot.agent.reputation?.completed, "25");
  assert.ok(snapshot.evidence.some((e) => e.id === "agent-bond"));
});

test("collectSnapshot refuses a mismatched chain id", async () => {
  const rpc = new RpcClient(async (method) => (method === "eth_chainId" ? "0x1" : "0x0"));
  await assert.rejects(
    () => collectSnapshot(rpc, getNetwork("sepolia"), { address: OWNER }),
    /does not match/,
  );
});

test("task handler returns a signed markdown report", async () => {
  const key = "0x" + "33".repeat(32);
  const handler = createTaskHandler({ rpc: new RpcClient(fakeTransport()), privateKey: key });
  const text = await handler({ skill: "wallet", values: { address: OWNER }, task: "agent 42" });
  assert.match(text, /BondSentry report: GO/);
  assert.match(text, new RegExp(addressFromPrivateKey(key)));
});

test("buildReport hash is stable and signature verifies", async () => {
  const rpc = new RpcClient(fakeTransport());
  const snapshot = await collectSnapshot(rpc, getNetwork("sepolia"), { address: OWNER, agentId: 42n });
  const key = "0x" + "44".repeat(32);
  const now = new Date("2026-12-18T00:00:00Z");
  const first = buildReport(snapshot, { privateKey: key, now });
  const second = buildReport(snapshot, { privateKey: key, now });
  assert.equal(first.reportHash, second.reportHash);
  assert.equal(first.signature.signed, true);
  assert.equal(
    recoverMessageSigner(reportSigningMessage(first.reportHash), first.signature.signature!),
    addressFromPrivateKey(key),
  );
  const markdown = renderMarkdown(first);
  assert.match(markdown, /Evidence \(re-checkable at the pinned block\)/);
});

test("unsigned report is clearly marked", async () => {
  const rpc = new RpcClient(fakeTransport());
  const snapshot = await collectSnapshot(rpc, getNetwork("sepolia"), { address: OWNER });
  const report = buildReport(snapshot, {});
  assert.equal(report.signature.signed, false);
  assert.match(report.signature.note, /unsigned/);
});
