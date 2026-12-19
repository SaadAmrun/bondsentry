/*
 * TEST · runs your method on a real example, without Elyra.
 * Run it with: npm test
 * This script calls the `run` function with a few realistic requests
 * and prints the resulting Markdown report to the console.
 */
import { run } from "./method.js";

async function main() {
  // Example 1: the public Elyra AgentRegistry contract on Sepolia
  const request1 = "Check the counterparty at 0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724 before I release escrow: is it safe to pay? Give me the evidence.";

  // Example 2: a random EOA address with some balance on Sepolia
  const request2 = "Check the counterparty at 0x0000000000000000000000000000000000000000 before I release escrow: is it safe to pay? Give me the evidence.";

  // Example 3: a known contract address (e.g., a simple ERC‑20 on Sepolia)
  const request3 = "Check the counterparty at 0x5c69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f before I release escrow: is it safe to pay? Give me the evidence.";

  const results = [request1, request2, request3].map(r => run(r));
  const reports = await Promise.all(results);

  reports.forEach((report, idx) => {
    console.log(`\n=== Report ${idx + 1} ===\n`);
    console.log(report);
  });
}

main().catch(err => {
  console.error("Error running tests:", err);
  process.exit(1);
});