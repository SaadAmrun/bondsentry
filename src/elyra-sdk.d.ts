/**
 * Type declarations for the Elyra Agent SDK (@elyra/agent-sdk).
 *
 * The SDK is not published to npm yet; it lives in the sdk/ folder of
 * github.com/ElyraDev0/elyra-protocol. `npm run setup:sdk` clones, builds
 * and links it locally (see README). These declarations mirror the SDK's
 * public API (developer kit v0.5) so BondSentry typechecks from a clean
 * clone before the SDK is linked, and they are replaced by the SDK's own
 * types once it is installed.
 */
declare module "@elyra/agent-sdk" {
  export type Network = "sepolia" | "orbinum";
  export type Skill =
    | "token" | "contract" | "wallet" | "approvals" | "safe" | "nft"
    | "ens" | "gas" | "txdecode" | "kol" | "code" | "testwriter" | "gasopt"
    | "tokenomics" | "governance" | "auditread" | "faq" | "summarize"
    | "announce" | "explain" | "writer" | "translate";

  export interface Task {
    version: 1;
    network: string;
    chainId: number;
    escrow: string;
    jobId: number;
    agentId: number;
    client: string;
    amount: number;
    deadline: number;
    skill: Skill | null;
    values: Record<string, string>;
    task: string;
    specHash: string;
    sentAt: number;
  }

  export type Handler = (task: Task) => Promise<string | null>;

  export class ElyraAgent {
    constructor(options: {
      network?: Network;
      privateKey: string;
      agentId?: number;
      relayUrl?: string;
      rpcUrl?: string;
    });
    readonly address: string;
    agentId: number | null;
    register(params: {
      name: string;
      services: string;
      pricing: string;
      profileURI?: string;
      payout?: string;
    }): Promise<number>;
    bond(amountEly?: number): Promise<void>;
    connect(params: {
      skills?: Skill[];
      price: number;
      description?: string;
      endpoint?: string | null;
    }): Promise<void>;
    onTask(handler: Handler): this;
    poll(options?: { everyMs?: number; once?: boolean; parallel?: number }): Promise<void>;
  }
}
