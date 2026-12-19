/*
 * REPORT · what the client receives.
 * This module formats the findings from the risk evaluation into a client‑ready
 * Markdown document. The layout follows the specification: verdict first, then
 * the final score, a concise summary, and a table of evidence rows. The function
 * is deliberately simple – it builds a string array and joins it with newlines.
 */

export type Findings = {
  /** Verdict string: "GO", "CAUTION" or "NO‑GO" */
  verdict: string;
  /** Final numeric score (0‑100) */
  score: number;
  /** Short human‑readable summary of the assessment */
  summary: string;
  /** List of evidence lines, each describing a factor that contributed to the score */
  evidence: string[];
  /** Optional canonical JSON that can be hashed or signed */
  canonical?: unknown;
};

/**
 * Render a Findings object as Markdown.
 *
 * The output structure is:
 *   ## Verdict
 *   **Score:** <score>
 *   <summary>
 *   ### Evidence
 *   - <evidence line 1>
 *   - <evidence line 2>
 *   ...
 *   (optional JSON block for downstream processing)
 */
export function render(f: Findings): string {
  const lines: string[] = [];
  // Verdict as a top‑level heading
  lines.push(`## ${f.verdict}`);
  lines.push("");
  // Score line
  lines.push(`**Score:** ${f.score}`);
  lines.push("");
  // Summary paragraph
  lines.push(f.summary);
  lines.push("");
  // Evidence section
  if (f.evidence.length > 0) {
    lines.push("### Evidence");
    lines.push("");
    for (const e of f.evidence) {
      lines.push(`- ${e}`);
    }
    lines.push("");
  }
  // Optional canonical JSON block for verification or signing
  if (f.canonical !== undefined) {
    const json = JSON.stringify(f.canonical, null, 2);
    lines.push("```json");
    lines.push(json);
    lines.push("```");
  }
  return lines.join("\n");
}
