import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreSnapshot } from "../src/scoring.js";
import type { ChainSnapshot } from "../src/types.js";

const OWNER = "0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe";
const BLOCK_TIME = 1_800_000_000n;

function baseSnapshot(overrides: Partial<ChainSnapshot> = {}): ChainSnapshot {
  return {
    network: "sepolia",
    chainId: "11155111",
    rpcUrl: "https://example.invalid",
    subject: OWNER,
    blockNumber: "1000",
    blockHash: "0x" + "ab".repeat(32),
    blockTimestamp: BLOCK_TIME.toString(),
    balanceWei: (10n ** 18n).toString(),
    nonce: "50",
    kind: "eoa",
    codeSizeBytes: 0,
    codeHash: null,
    delegationTarget: null,
    opcodes: { delegatecall: false, callcode: false, selfdestruct: false, create2: false, distinct: 0 },
    proxy: { isProxy: false, implementation: null, admin: null, beacon: null },
    owner: { ok: false, value: null, error: "not a contract" },
    erc20: null,
    agent: {
      requestedId: null,
      registration: null,
      reputation: null,
      bond: null,
      isActive: null,
      isSuspended: null,
      badOutcomes: null,
      skippedReason: "no agent id supplied",
    },
    evidence: [],
    ...overrides,
  };
}

function agentSnapshot(agentOverrides: Partial<ChainSnapshot["agent"]> = {}): ChainSnapshot {
  return baseSnapshot({
    agent: {
      requestedId: "42",
      registration: {
        ok: true,
        value: {
          agentId: "42",
          owner: OWNER,
          payout: OWNER,
          active: true,
          createdAt: (BLOCK_TIME - 30n * 86_400n).toString(),
          name: "Good Agent",
          services: "wallet:risk",
          pricing: "0.5 tUSDC/job",
          profileURI: "",
        },
        error: null,
      },
      reputation: { completed: "25", refunded: "0", disputesLost: "0", earned: "0", timeouts: "0" },
      bond: {
        bondWei: (100n * 10n ** 18n).toString(),
        pendingWei: "0",
        unlockAt: "0",
        isVerified: true,
      },
      isActive: true,
      isSuspended: false,
      badOutcomes: { bad: "0", total: "25" },
      skippedReason: null,
      ...agentOverrides,
    },
  });
}

test("established wallet without agent checks scores GO", () => {
  const result = scoreSnapshot(baseSnapshot());
  assert.equal(result.verdict, "GO");
  assert.equal(result.score, 100);
});

test("fresh unfunded wallet is a hard NO-GO", () => {
  const result = scoreSnapshot(baseSnapshot({ nonce: "0", balanceWei: "0" }));
  assert.equal(result.verdict, "NO-GO");
  assert.ok(result.findings.some((f) => f.id === "fresh-unfunded-wallet" && f.severity === "critical"));
});

test("low activity deducts but does not hard-stop", () => {
  const result = scoreSnapshot(baseSnapshot({ nonce: "3" }));
  assert.equal(result.score, 80);
  assert.equal(result.verdict, "GO");
  const lower = scoreSnapshot(baseSnapshot({ nonce: "10" }));
  assert.equal(lower.score, 92);
});

test("bonded, active, clean agent owned by the subject is GO", () => {
  const result = scoreSnapshot(agentSnapshot());
  assert.equal(result.verdict, "GO");
  assert.equal(result.score, 100);
  assert.ok(result.findings.some((f) => f.id === "bond-verified"));
  assert.ok(result.findings.some((f) => f.id === "clean-track-record"));
});

test("unregistered agent id is a hard NO-GO", () => {
  const result = scoreSnapshot(
    agentSnapshot({ registration: { ok: false, value: null, error: "execution reverted" } }),
  );
  assert.equal(result.verdict, "NO-GO");
  assert.ok(result.findings.some((f) => f.id === "agent-not-registered"));
});

test("owner mismatch is critical and caps the verdict at CAUTION or worse", () => {
  const snapshot = agentSnapshot();
  snapshot.agent.registration!.value!.owner = "0x52908400098527886E0F7030069857D2E4169EE7";
  const result = scoreSnapshot(snapshot);
  assert.notEqual(result.verdict, "GO");
  assert.ok(result.findings.some((f) => f.id === "owner-mismatch" && f.severity === "critical"));
});

test("zero bond and pending withdrawal both deduct", () => {
  const noBond = scoreSnapshot(
    agentSnapshot({ bond: { bondWei: "0", pendingWei: "0", unlockAt: "0", isVerified: false } }),
  );
  assert.ok(noBond.findings.some((f) => f.id === "no-bond"));
  assert.equal(noBond.score, 75);
  const pending = scoreSnapshot(
    agentSnapshot({
      bond: {
        bondWei: (100n * 10n ** 18n).toString(),
        pendingWei: (100n * 10n ** 18n).toString(),
        unlockAt: "1800000000",
        isVerified: true,
      },
    }),
  );
  assert.ok(pending.findings.some((f) => f.id === "bond-withdrawal-pending"));
  assert.equal(pending.score, 90);
});

test("suspended agent is a hard NO-GO", () => {
  const result = scoreSnapshot(agentSnapshot({ isSuspended: true, isActive: false }));
  assert.equal(result.verdict, "NO-GO");
});

test("bad outcome ratio over 30% is critical", () => {
  const result = scoreSnapshot(
    agentSnapshot({
      reputation: { completed: "5", refunded: "4", disputesLost: "1", earned: "0", timeouts: "0" },
    }),
  );
  assert.ok(result.findings.some((f) => f.id === "bad-outcome-ratio" && f.severity === "critical"));
  assert.notEqual(result.verdict, "GO");
});

test("upgradeable proxy contract deducts for upgrade risk", () => {
  const result = scoreSnapshot(
    baseSnapshot({
      kind: "contract",
      codeSizeBytes: 5000,
      codeHash: "0x" + "cd".repeat(32),
      proxy: {
        isProxy: true,
        implementation: "0x52908400098527886E0F7030069857D2E4169EE7",
        admin: OWNER,
        beacon: null,
      },
    }),
  );
  assert.ok(result.findings.some((f) => f.id === "upgradeable-proxy"));
  assert.equal(result.score, 85);
});

test("EIP-7702 delegation deducts and names the target", () => {
  const result = scoreSnapshot(
    baseSnapshot({
      kind: "eip7702-delegated",
      codeSizeBytes: 23,
      delegationTarget: "0x52908400098527886E0F7030069857D2E4169EE7",
    }),
  );
  const finding = result.findings.find((f) => f.id === "eip7702-delegation");
  assert.ok(finding);
  assert.match(finding.message, /52908400098527886E0F7030069857D2E4169EE7/);
});

test("scoring is deterministic for the same snapshot", () => {
  const snapshot = agentSnapshot();
  assert.deepEqual(scoreSnapshot(snapshot), scoreSnapshot(snapshot));
});
