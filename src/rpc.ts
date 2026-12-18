/**
 * Read-only JSON-RPC client. The transport is injectable so tests can drive
 * the whole checker with a fake chain, while production uses fetch against a
 * public RPC endpoint. BondSentry only ever calls read methods.
 */

export type RpcTransport = (method: string, params: unknown[]) => Promise<unknown>;

export class RpcError extends Error {
  readonly code: number | undefined;
  constructor(message: string, code?: number) {
    super(message);
    this.name = "RpcError";
    this.code = code;
  }
}

/** Default transport: POST JSON-RPC 2.0 to `url` with a timeout. */
export function httpTransport(url: string, timeoutMs = 20_000): RpcTransport {
  let nextId = 1;
  return async (method, params) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
        signal: controller.signal,
      });
      if (!response.ok) throw new RpcError(`RPC HTTP ${response.status} for ${method}`);
      const body = (await response.json()) as {
        result?: unknown;
        error?: { code?: number; message?: string };
      };
      if (body.error) {
        throw new RpcError(body.error.message ?? `RPC error for ${method}`, body.error.code);
      }
      return body.result;
    } finally {
      clearTimeout(timer);
    }
  };
}

export function quantityToBigint(value: unknown, what: string): bigint {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]*$/.test(value)) {
    throw new RpcError(`unexpected ${what} from RPC: ${JSON.stringify(value)}`);
  }
  return value === "0x" ? 0n : BigInt(value);
}

export function blockTag(blockNumber: bigint): string {
  return "0x" + blockNumber.toString(16);
}

export interface BlockInfo {
  number: bigint;
  hash: string;
  timestamp: bigint;
}

export class RpcClient {
  constructor(private readonly transport: RpcTransport) {}

  static http(url: string, timeoutMs?: number): RpcClient {
    return new RpcClient(httpTransport(url, timeoutMs));
  }

  async chainId(): Promise<bigint> {
    return quantityToBigint(await this.transport("eth_chainId", []), "chain id");
  }

  async blockNumber(): Promise<bigint> {
    return quantityToBigint(await this.transport("eth_blockNumber", []), "block number");
  }

  async getBlock(blockNumber: bigint): Promise<BlockInfo> {
    const block = (await this.transport("eth_getBlockByNumber", [blockTag(blockNumber), false])) as {
      number?: string;
      hash?: string;
      timestamp?: string;
    } | null;
    if (!block || typeof block.hash !== "string") {
      throw new RpcError(`block ${blockNumber} not found`);
    }
    return {
      number: quantityToBigint(block.number, "block number"),
      hash: block.hash,
      timestamp: quantityToBigint(block.timestamp, "block timestamp"),
    };
  }

  async getBalance(address: string, blockNumber: bigint): Promise<bigint> {
    return quantityToBigint(
      await this.transport("eth_getBalance", [address, blockTag(blockNumber)]),
      "balance",
    );
  }

  async getTransactionCount(address: string, blockNumber: bigint): Promise<bigint> {
    return quantityToBigint(
      await this.transport("eth_getTransactionCount", [address, blockTag(blockNumber)]),
      "transaction count",
    );
  }

  async getCode(address: string, blockNumber: bigint): Promise<string> {
    const code = await this.transport("eth_getCode", [address, blockTag(blockNumber)]);
    if (typeof code !== "string" || !/^0x[0-9a-fA-F]*$/.test(code)) {
      throw new RpcError(`unexpected code from RPC for ${address}`);
    }
    return code.toLowerCase();
  }

  async getStorageAt(address: string, slot: string, blockNumber: bigint): Promise<string> {
    const value = await this.transport("eth_getStorageAt", [address, slot, blockTag(blockNumber)]);
    if (typeof value !== "string" || !/^0x[0-9a-fA-F]{1,64}$/.test(value)) {
      throw new RpcError(`unexpected storage value from RPC for ${address} slot ${slot}`);
    }
    return "0x" + value.slice(2).padStart(64, "0").toLowerCase();
  }

  /** eth_call at a pinned block. Reverts surface as RpcError for the caller to record. */
  async call(to: string, data: string, blockNumber: bigint): Promise<string> {
    const result = await this.transport("eth_call", [{ to, data }, blockTag(blockNumber)]);
    if (typeof result !== "string" || !/^0x[0-9a-fA-F]*$/.test(result)) {
      throw new RpcError(`unexpected eth_call result for ${to}`);
    }
    return result.toLowerCase();
  }
}
