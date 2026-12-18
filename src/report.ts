/**
 * Report assembly: canonical JSON hashing (so the same report always hashes
 * the same), optional personal_sign signing with the agent key, and a
 * Markdown rendering a human payer can read before releasing escrow.
 */
import { formatEther } from "./checks.js";
import { keccak256Hex } from "./keccak.js";
import { addressFromPrivateKey, signMessage } from "./secp256k1.js";
import { scoreSnapshot } from "./scoring.js";
import type { BondSentryReport, ChainSnapshot } from "./types.js";

export const BONDSENTRY_VERSION = "0.1.0";

/** JSON with recursively sorted keys and bigint support: stable across runs. */
export function canonicalJson(value: unknown): string {
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + canonicalJson(v)).join(",") + "}";
}

export function reportSigningMessage(reportHash: string): string {
  return `BondSentry report ${reportHash}`;
}

export interface BuildReportOptions {
  /** Agent private key for signing; omit to produce an unsigned report. */
  privateKey?: string | null;
  /** Override generation time (tests). */
  now?: Date;
}

export function buildReport(snapshot: ChainSnapshot, options: BuildReportOptions = {}): BondSentryReport {
  const { score, verdict, findings } = scoreSnapshot(snapshot);
  const unsigned: Omit<BondSentryReport, "reportHash" | "signature"> = {
    tool: "BondSentry",
    version: BONDSENTRY_VERSION,
    generatedAt: (options.now ?? new Date()).toISOString(),
    subject: snapshot.subject,
    network: snapshot.network,
    chainId: snapshot.chainId,
    pinnedBlock: {
      number: snapshot.blockNumber,
      hash: snapshot.blockHash,
      timestamp: snapshot.blockTimestamp,
    },
    verdict,
    score,
    findings,
    snapshot,
  };
  const reportHash = keccak256Hex(canonicalJson(unsigned));
  let signature: BondSentryReport["signature"];
  if (options.privateKey) {
    const signer = addressFromPrivateKey(options.privateKey);
    signature = {
      signed: true,
      signer,
      signature: signMessage(options.privateKey, reportSigningMessage(reportHash)).serialized,
      note: "personal_sign over the report hash; recover the signer to verify BondSentry produced this report.",
    };
  } else {
    signature = {
      signed: false,
      signer: null,
      signature: null,
      note: "unsigned: no AGENT_KEY was provided. The report hash still pins the exact contents.",
    };
  }
  return { ...unsigned, reportHash, signature };
}

const SEVERITY_MARK: Record<string, string> = {
  critical: "⛔",
  warning: "⚠️",
  info: "ℹ️",
  positive: "✅",
};

export function renderMarkdown(report: BondSentryReport): string {
  const s = report.snapshot;
  const lines: string[] = [];
  lines.push(`# BondSentry report: ${report.verdict} (${report.score}/100)`);
  lines.push("");
  lines.push(`- **Subject:** \`${report.subject}\` (${s.kind})`);
  lines.push(`- **Network:** ${report.network} (chain ${report.chainId})`);
  lines.push(
    `- **Pinned block:** #${report.pinnedBlock.number} \`${report.pinnedBlock.hash}\` (${new Date(Number(report.pinnedBlock.timestamp) * 1000).toISOString()})`,
  );
  lines.push(`- **Balance:** ${formatEther(BigInt(s.balanceWei))} · **Nonce:** ${s.nonce}`);
  if (s.kind === "contract") {
    lines.push(`- **Bytecode:** ${s.codeSizeBytes} bytes, hash \`${s.codeHash}\``);
    if (s.proxy.isProxy) {
      lines.push(
        `- **Proxy:** implementation \`${s.proxy.implementation ?? s.proxy.beacon}\`${s.proxy.admin ? `, admin \`${s.proxy.admin}\`` : ""}`,
      );
    }
  }
  if (s.kind === "eip7702-delegated") {
    lines.push(`- **Delegates execution to:** \`${s.delegationTarget}\``);
  }
  if (s.agent.registration?.ok && s.agent.registration.value) {
    const reg = s.agent.registration.value;
    lines.push(
      `- **Elyra agent:** #${reg.agentId} "${reg.name}", owner \`${reg.owner}\`, active=${s.agent.isActive}, suspended=${s.agent.isSuspended}`,
    );
    if (s.agent.bond) {
      lines.push(
        `- **Bond:** ${formatEther(BigInt(s.agent.bond.bondWei))} tELY (verified=${s.agent.bond.isVerified})`,
      );
    }
    if (s.agent.reputation) {
      const r = s.agent.reputation;
      lines.push(
        `- **Reputation:** completed=${r.completed} refunded=${r.refunded} disputesLost=${r.disputesLost} timeouts=${r.timeouts}`,
      );
    }
  } else if (s.agent.skippedReason) {
    lines.push(`- **Elyra agent:** not checked (${s.agent.skippedReason})`);
  }
  lines.push("");
  lines.push("## Findings");
  lines.push("");
  if (report.findings.length === 0) lines.push("No findings.");
  for (const finding of report.findings) {
    const deduction = finding.deduction > 0 ? ` (-${finding.deduction})` : "";
    lines.push(`- ${SEVERITY_MARK[finding.severity] ?? ""} **${finding.id}**${deduction}: ${finding.message}`);
  }
  lines.push("");
  lines.push("## Evidence (re-checkable at the pinned block)");
  lines.push("");
  lines.push("| Check | Value | Raw | Source |");
  lines.push("| --- | --- | --- | --- |");
  for (const item of s.evidence) {
    const clean = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, " ");
    lines.push(`| ${clean(item.label)} | ${clean(item.value)} | \`${clean(item.raw)}\` | ${clean(item.source)} |`);
  }
  lines.push("");
  lines.push(`- **Report hash:** \`${report.reportHash}\``);
  lines.push(
    report.signature.signed
      ? `- **Signed by:** \`${report.signature.signer}\` (\`${report.signature.signature}\`)`
      : "- **Signed:** no (unsigned report)",
  );
  lines.push("");
  lines.push(
    "_BondSentry reads live chain state at one pinned block and scores it deterministically. " +
      "It is due diligence, not a guarantee: re-run it right before releasing escrow._",
  );
  return lines.join("\n") + "\n";
}
