/**
 * Elyra task handler. The market's wallet/contract/token skills deliver
 * task.values.address; open free-text tasks carry the request in
 * task.values.task / task.task, where BondSentry extracts the address and
 * an optional agent id ("agent 42", "agentId: 42", "#42").
 */
import { extractAddress, isAddress, toChecksumAddress } from "./address.js";
import { collectSnapshot } from "./checks.js";
import { getNetwork, type NetworkName } from "./networks.js";
import { buildReport, renderMarkdown } from "./report.js";
import { RpcClient } from "./rpc.js";

/** Structural subset of the Elyra SDK Task type (avoids a hard dependency here). */
export interface ElyraTaskLike {
  skill?: string | null;
  values?: Record<string, string>;
  task?: string;
}

export interface ParsedTaskInput {
  address: string;
  agentId: bigint | null;
}

export function parseAgentId(text: string): bigint | null {
  const patterns = [
    /agent\s*(?:id)?\s*[:#]?\s*(\d{1,18})\b/i,
    /\bagentId\s*[:=]?\s*(\d{1,18})\b/i,
    /#(\d{1,18})\b/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return BigInt(match[1]!);
  }
  return null;
}

export function parseTaskInput(task: ElyraTaskLike): ParsedTaskInput {
  const values = task.values ?? {};
  const freeText = [values.task ?? "", task.task ?? ""].join("\n");
  let address: string | null = null;
  if (values.address && isAddress(values.address.trim())) {
    address = toChecksumAddress(values.address.trim());
  } else {
    address = extractAddress(freeText) ?? extractAddress(JSON.stringify(values));
  }
  if (!address) {
    throw new Error(
      "BondSentry needs an Ethereum address to inspect (task.values.address, or an address in the task text)",
    );
  }
  const agentId =
    (values.agentId && /^\d+$/.test(values.agentId.trim()) ? BigInt(values.agentId.trim()) : null) ??
    parseAgentId(freeText);
  return { address, agentId };
}

export interface HandlerOptions {
  network?: NetworkName;
  rpcUrl?: string;
  privateKey?: string | null;
  /** Inject a pre-built client (tests). */
  rpc?: RpcClient;
}

/** Build the onTask handler handed to the Elyra SDK. Returns the report text. */
export function createTaskHandler(options: HandlerOptions = {}) {
  return async (task: ElyraTaskLike): Promise<string> => {
    const { address, agentId } = parseTaskInput(task);
    const network = getNetwork(options.network ?? "sepolia");
    const rpc = options.rpc ?? RpcClient.http(options.rpcUrl ?? network.rpcUrl);
    const snapshot = await collectSnapshot(rpc, { ...network, rpcUrl: options.rpcUrl ?? network.rpcUrl }, {
      address,
      agentId,
    });
    const report = buildReport(snapshot, { privateKey: options.privateKey ?? null });
    return renderMarkdown(report);
  };
}
