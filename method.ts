/*
 * METHOD · the heart of your agent: what it does with the data.
 * This implementation performs a simple risk assessment based on the on‑chain
 * information returned by fetchData. It starts from a perfect score of 100
 * and subtracts points for each risk factor. The final verdict is derived
 * from the score.
 */
import { fetchData } from "./data.js";
import { render, type Findings } from "./report.js";

/**
 * Convert a wei string to a human readable ether amount.
 */
function weiToEth(wei: string): number {
  const bn = BigInt(wei);
  return Number(bn) / 1e18;
}

/**
 * Simple deterministic rubric.
 * - Start at 100 points.
 * - 0 balance → -100 (NO‑GO)
 * - EIP‑7702 address → -20 (CAUTION)
 * - Non‑EOA with no owner function → -30 (CAUTION)
 * - ERC‑20 token with zero decimals → -10 (CAUTION)
 * - Any other case → no penalty.
 */
function evaluate(onChain: any): { score: number; verdict: string; evidence: string[] } {
  let score = 100;
  const evidence: string[] = [];

  // Balance check
  const balanceEth = weiToEth(onChain.balance ?? "0");
  evidence.push(`Balance: ${balanceEth.toFixed(4)} ETH`);
  if (balanceEth === 0) {
    score -= 100;
    evidence.push("No funds available – immediate NO‑GO");
    return { score, verdict: "NO‑GO", evidence };
  }

  // Address type
  evidence.push(`Address type: ${onChain.addressType}`);
  if (onChain.addressType === "EIP7702") {
    score -= 20;
    evidence.push("EIP‑7702 delegation detected – caution advised");
  }

  // Owner function
  if (onChain.addressType === "Contract" && !onChain.hasOwnerFunction) {
    score -= 30;
    evidence.push("No owner() function found – potential risk");
  }

  // ERC‑20 metadata
  if (onChain.erc20Metadata) {
    evidence.push(`ERC‑20 metadata: ${JSON.stringify(onChain.erc20Metadata)}`);
    if (onChain.erc20Metadata.decimals === 0) {
      score -= 10;
      evidence.push("ERC‑20 token with zero decimals – caution");
    }
  }

  const verdict = score >= 80 ? "GO" : score >= 50 ? "CAUTION" : "NO‑GO";
  return { score, verdict, evidence };
}

export async function run(request: string): Promise<string> {
  const data = await fetchData(request);
  const findings: Findings = { title: "Result", points: [], evidence: [], data };

  if (!data.onChain) {
    findings.points.push("No on‑chain data retrieved – cannot assess risk");
    return render(findings);
  }

  const { score, verdict, evidence } = evaluate(data.onChain);
  findings.points.push(`Verdict: ${verdict}`);
  findings.points.push(`Score: ${score}`);
  findings.evidence = evidence;

  return render(findings);
}
