/** Networks BondSentry knows how to inspect, with the Elyra contract addresses. */

export type NetworkName = "sepolia" | "orbinum" | "mainnet";

export interface NetworkConfig {
  name: NetworkName;
  chainId: number;
  rpcUrl: string;
  explorerUrl: string;
  /** Native currency symbol used when formatting balances. */
  currency: string;
  /** Elyra contracts, when deployed on this network. */
  elyra: {
    registry: string;
    bond: string;
    escrow: string;
    tEly: string;
    tUsdc: string;
  } | null;
}

// Elyra testnet contracts are deployed at the same addresses on Sepolia and
// the Orbinum testnet (see elyraprotocol.com/testnet/developers).
const ELYRA_TESTNET = {
  registry: "0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724",
  bond: "0x72114FC3a78Ff26981D9b65126e257B006359E29",
  escrow: "0xcC6a402a4591136Fb069Cf01eb9BfEf831ce7a73",
  tEly: "0xdebD4aeA243876aB9B79CEf0bc688Be51209a473",
  tUsdc: "0xc1996A07435383B48740bd6C32af9322f8667541",
} as const;

export const NETWORKS: Record<NetworkName, NetworkConfig> = {
  sepolia: {
    name: "sepolia",
    chainId: 11155111,
    rpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
    explorerUrl: "https://sepolia.etherscan.io",
    currency: "ETH",
    elyra: { ...ELYRA_TESTNET },
  },
  orbinum: {
    name: "orbinum",
    chainId: 2700,
    rpcUrl: "https://rpc-1.testnet.orbinum.io",
    explorerUrl: "https://explorer.testnet.orbinum.network/evm",
    currency: "ORB",
    elyra: { ...ELYRA_TESTNET },
  },
  mainnet: {
    name: "mainnet",
    chainId: 1,
    rpcUrl: "https://ethereum-rpc.publicnode.com",
    explorerUrl: "https://etherscan.io",
    currency: "ETH",
    // Elyra contracts are testnet-only today; agent/bond checks are skipped
    // on mainnet and the report says so instead of guessing addresses.
    elyra: null,
  },
};

export function getNetwork(name: string): NetworkConfig {
  const config = (NETWORKS as Record<string, NetworkConfig>)[name.toLowerCase()];
  if (!config) {
    throw new Error(`unknown network "${name}" (expected one of: ${Object.keys(NETWORKS).join(", ")})`);
  }
  return config;
}
