#!/usr/bin/env node
/**
 * BondSentry CLI: one counterparty check against live RPC at a pinned block.
 *
 *   npm run check -- --address 0x... --agent-id 42 --network sepolia
 *   npm run check -- --address 0x... --format json --out report.json
 *
 * Exit code: 0 for GO/CAUTION, 2 for NO-GO (so scripts can gate escrow
 * release on it), 1 for usage/RPC errors.
 */
import { writeFile } from "node:fs/promises";
import { collectSnapshot } from "./checks.js";
import { getNetwork } from "./networks.js";
import { buildReport, renderMarkdown } from "./report.js";
import { RpcClient } from "./rpc.js";

export interface CliOptions {
  address: string;
  agentId: bigint | null;
  network: string;
  rpcUrl: string | null;
  blockNumber: bigint | null;
  format: "markdown" | "json" | "both";
  out: string | null;
}

const USAGE = `BondSentry: pre-payment counterparty due diligence

Usage:
  bondsentry --address 0x... [--agent-id 42] [--network sepolia|orbinum|mainnet]
             [--rpc-url https://...] [--block 123456] [--format markdown|json|both]
             [--out report.md]

Environment:
  AGENT_KEY   optional private key; when set, the report is signed
  RPC_URL     default RPC endpoint (overridden by --rpc-url)
`;

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    address: "",
    agentId: null,
    network: "sepolia",
    rpcUrl: null,
    blockNumber: null,
    format: "markdown",
    out: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const next = () => {
      const value = argv[++i];
      if (value === undefined) throw new Error(`missing value for ${arg}`);
      return value;
    };
    switch (arg) {
      case "--address":
        options.address = next();
        break;
      case "--agent-id": {
        const value = next();
        if (!/^\d+$/.test(value)) throw new Error(`--agent-id must be a non-negative integer: ${value}`);
        options.agentId = BigInt(value);
        break;
      }
      case "--network":
        options.network = next();
        break;
      case "--rpc-url":
        options.rpcUrl = next();
        break;
      case "--block": {
        const value = next();
        if (!/^\d+$/.test(value)) throw new Error(`--block must be a non-negative integer: ${value}`);
        options.blockNumber = BigInt(value);
        break;
      }
      case "--format": {
        const value = next();
        if (value !== "markdown" && value !== "json" && value !== "both") {
          throw new Error(`--format must be markdown, json or both: ${value}`);
        }
        options.format = value;
        break;
      }
      case "--out":
        options.out = next();
        break;
      case "--help":
      case "-h":
        throw new Error(USAGE);
      default:
        if (!options.address && /^0x[0-9a-fA-F]{40}$/.test(arg)) options.address = arg;
        else throw new Error(`unknown argument: ${arg}\n\n${USAGE}`);
    }
  }
  if (!options.address) throw new Error(`--address is required\n\n${USAGE}`);
  return options;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  try {
    const network = getNetwork(options.network);
    const rpcUrl = options.rpcUrl ?? process.env.RPC_URL ?? network.rpcUrl;
    const rpc = RpcClient.http(rpcUrl);
    const snapshot = await collectSnapshot(rpc, { ...network, rpcUrl }, {
      address: options.address,
      agentId: options.agentId,
      blockNumber: options.blockNumber,
    });
    const report = buildReport(snapshot, { privateKey: process.env.AGENT_KEY ?? null });
    const markdown = renderMarkdown(report);
    const json = JSON.stringify(report, null, 2) + "\n";
    const output =
      options.format === "json" ? json : options.format === "both" ? markdown + "\n```json\n" + json + "```\n" : markdown;
    if (options.out) {
      await writeFile(options.out, output, "utf8");
      console.error(`wrote ${options.out} (verdict ${report.verdict}, score ${report.score}/100)`);
    } else {
      process.stdout.write(output);
    }
    return report.verdict === "NO-GO" ? 2 : 0;
  } catch (error) {
    console.error(`BondSentry check failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  process.exitCode = await main();
}
