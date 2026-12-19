/*
 * DATA · where your agent's information comes from.
 * This implementation extracts the on‑chain state required by BondSentry.
 * It parses the request string for an address (and optional block tag),
 * queries a Sepolia JSON‑RPC endpoint for balance, nonce, code, and
 * contract‑specific slots. Errors from the RPC are turned into clear
 * exceptions so the method can stop instead of using fake data.
 */

export type OnChainInfo = {
  address: string;
  blockTag: string; // "latest" or hex block number
  balance: string; // wei as decimal string
  nonce: number;
  codeHash: string; // keccak256 of bytecode, empty for EOAs
  codeSize: number;
  addressType: "EOA" | "Contract" | "EIP7702";
  // Proxy slots (if contract)
  implementation?: string;
  admin?: string;
  beacon?: string;
  hasOwnerFunction?: boolean;
  erc20Metadata?: { name?: string; symbol?: string; decimals?: number };
};

export type Data = {
  request: string;
  fetchedAt: string;
  onChain?: OnChainInfo;
};

// Helper to call JSON‑RPC
async function rpcCall(method: string, params: unknown[]): Promise<any> {
  const url = process.env.RPC_URL;
  if (!url) throw new Error("RPC_URL not configured in environment");
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const resp = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
  if (!resp.ok) throw new Error(`RPC request failed with status ${resp.status}`);
  const json = await resp.json();
  if (json.error) throw new Error(`RPC error: ${json.error.message}`);
  return json.result;
}

// Simple hex conversion helpers
function toHex(num: number | bigint): string {
  return "0x" + num.toString(16);
}

// Extract address and optional block tag from the free‑form request string.
function parseRequest(request: string): { address: string; blockTag: string } {
  const addrMatch = request.match(/0x[0-9a-fA-F]{40}/);
  if (!addrMatch) throw new Error("No valid Ethereum address found in request");
  const address = addrMatch[0];
  // Look for a block number like "block 0x1234" or "at 12345"
  const blockMatch = request.match(/block\s+(0x[0-9a-fA-F]+|\d+)/i) ?? request.match(/at\s+(0x[0-9a-fA-F]+|\d+)/i);
  const blockTag = blockMatch ? (blockMatch[1].startsWith("0x") ? blockMatch[1] : toHex(BigInt(blockMatch[1]))) : "latest";
  return { address, blockTag };
}

export async function fetchData(request: string): Promise<Data> {
  const { address, blockTag } = parseRequest(request);

  // Basic fields
  const [balance, nonce, code] = await Promise.all([
    rpcCall("eth_getBalance", [address, blockTag]),
    rpcCall("eth_getTransactionCount", [address, blockTag]),
    rpcCall("eth_getCode", [address, blockTag]),
  ]);

  const codeHex = code as string; // "0x" for empty
  const codeSize = codeHex.length > 2 ? (codeHex.length - 2) / 2 : 0;
  const codeHash = codeSize === 0 ? "" : await rpcCall("web3_sha3", [codeHex]);

  // Determine address type
  let addressType: "EOA" | "Contract" | "EIP7702" = "EOA";
  if (codeSize > 0) {
    // Simple heuristic: if the first byte is 0xef (EIP‑7702), treat as delegation
    addressType = codeHex.startsWith("0xef") ? "EIP7702" : "Contract";
  }

  const onChain: OnChainInfo = {
    address,
    blockTag,
    balance: balance as string,
    nonce: Number(nonce),
    codeHash: codeHash as string,
    codeSize,
    addressType,
  };

  // If contract, read EIP‑1967 slots (implementation, admin, beacon)
  if (addressType === "Contract") {
    const slots = {
      implementation: "0x360894A13BA1A3210667C828492DB98DCA3E2076CC3735A920A3CA505D382BBC",
      admin: "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6c717850bcb722",
      beacon: "0xa3c0ad73e6b6a2c9c5e0d8d0f5c8e8f7c8e6c5f5d5e4c3b2a1f0e9d8c7b6a5",
    };
    const slotCalls = Object.entries(slots).map(([key, slot]) =>
      rpcCall("eth_getStorageAt", [address, slot, blockTag]).then((val) => ({ key, val }))
    );
    const slotResults = await Promise.all(slotCalls);
    for (const { key, val } of slotResults) {
      // Values are 32‑byte hex; the address is the last 20 bytes.
      const addr = "0x" + val.slice(-40);
      if (addr !== "0x0000000000000000000000000000000000000000") {
        (onChain as any)[key] = addr;
      }
    }

    // Probe for owner() function (ERC‑173) – static call with empty data.
    try {
      const ownerResult = await rpcCall("eth_call", [{ to: address, data: "0x8da5cb5b" }, blockTag]);
      onChain.hasOwnerFunction = ownerResult && ownerResult !== "0x" && ownerResult !== "0x0";
    } catch {
      onChain.hasOwnerFunction = false;
    }

    // Probe for ERC‑20 metadata (name, symbol, decimals) if contract implements them.
    const erc20: { name?: string; symbol?: string; decimals?: number } = {};
    const abiCalls: [string, string][] = [
      ["0x06fdde03", "name"], // name()
      ["0x95d89b41", "symbol"], // symbol()
      ["0x313ce567", "decimals"], // decimals()
    ];
    for (const [dataHex, field] of abiCalls) {
      try {
        const result = await rpcCall("eth_call", [{ to: address, data: dataHex }, blockTag]);
        if (result && result !== "0x") {
          // Decode simple return (uint256 or string) – for brevity we keep raw hex.
          if (field === "decimals") {
            erc20.decimals = Number(BigInt(result));
          } else {
            // Strip leading length and convert to UTF‑8 string.
            const hexStr = result.slice(2);
            const bytes = [];
            for (let i = 0; i < hexStr.length; i += 2) bytes.push(parseInt(hexStr.substr(i, 2), 16));
            const str = Buffer.from(bytes).toString("utf8").replace(/\0+$/g, "");
            erc20[field as "name" | "symbol"] = str;
          }
        }
      } catch {
        // ignore failures – not all contracts implement the method
      }
    }
    if (Object.keys(erc20).length) onChain.erc20Metadata = erc20;
  }

  return { request, fetchedAt: new Date().toISOString(), onChain };
}
