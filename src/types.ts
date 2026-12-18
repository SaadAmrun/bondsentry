import type { AccountKind } from "./bytecode.js";

/** One verifiable observation. `raw` is the exact value read from chain. */
export interface Evidence {
  id: string;
  label: string;
  /** Human-readable value. */
  value: string;
  /** Raw on-chain value (hex/decimal) a reader can re-check at the pinned block. */
  raw: string;
  source: string;
}

export interface ProbeResult<T> {
  ok: boolean;
  value: T | null;
  /** Why the probe failed (revert, empty return, decode error), when it did. */
  error: string | null;
}

export interface AgentRegistration {
  agentId: string;
  owner: string;
  payout: string;
  active: boolean;
  createdAt: string; // unix seconds, decimal
  name: string;
  services: string;
  pricing: string;
  profileURI: string;
}

export interface AgentReputation {
  completed: string;
  refunded: string;
  disputesLost: string;
  earned: string;
  timeouts: string;
}

export interface AgentBondInfo {
  bondWei: string;
  pendingWei: string;
  unlockAt: string;
  isVerified: boolean;
}

export interface Erc20Info {
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: string | null;
}

/** Everything BondSentry read from chain, before scoring. All bigints are decimal strings. */
export interface ChainSnapshot {
  network: string;
  chainId: string;
  rpcUrl: string;
  subject: string;
  blockNumber: string;
  blockHash: string;
  blockTimestamp: string;
  balanceWei: string;
  nonce: string;
  kind: AccountKind;
  codeSizeBytes: number;
  codeHash: string | null;
  delegationTarget: string | null;
  opcodes: {
    delegatecall: boolean;
    callcode: boolean;
    selfdestruct: boolean;
    create2: boolean;
    distinct: number;
  };
  proxy: {
    isProxy: boolean;
    implementation: string | null;
    admin: string | null;
    beacon: string | null;
  };
  owner: ProbeResult<string>;
  erc20: Erc20Info | null;
  agent: {
    requestedId: string | null;
    /** null when no agent id was requested or the network has no Elyra contracts. */
    registration: ProbeResult<AgentRegistration> | null;
    reputation: AgentReputation | null;
    bond: AgentBondInfo | null;
    isActive: boolean | null;
    isSuspended: boolean | null;
    badOutcomes: { bad: string; total: string } | null;
    /** Why agent checks were skipped, when they were. */
    skippedReason: string | null;
  };
  evidence: Evidence[];
}

export type Verdict = "GO" | "CAUTION" | "NO-GO";

export interface Finding {
  id: string;
  severity: "critical" | "warning" | "info" | "positive";
  /** Points deducted from 100 (0 for info/positive findings). */
  deduction: number;
  message: string;
}

export interface ScoreResult {
  score: number;
  verdict: Verdict;
  findings: Finding[];
}

export interface BondSentryReport {
  tool: "BondSentry";
  version: string;
  generatedAt: string;
  subject: string;
  network: string;
  chainId: string;
  pinnedBlock: { number: string; hash: string; timestamp: string };
  verdict: Verdict;
  score: number;
  findings: Finding[];
  snapshot: ChainSnapshot;
  /** keccak256 of the canonical JSON of this report without hash/signature fields. */
  reportHash: string;
  signature: {
    signed: boolean;
    signer: string | null;
    /** personal_sign signature over `BondSentry report <reportHash>`, when signed. */
    signature: string | null;
    note: string;
  };
}
