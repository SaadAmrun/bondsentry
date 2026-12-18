#!/usr/bin/env node
/**
 * BondSentry as an Elyra market agent.
 *
 * Nothing here runs on import, and no transaction is sent unless an explicit
 * subcommand is given:
 *
 *   npm run agent -- register   # once: register on-chain (needs AGENT_KEY + gas)
 *   npm run agent -- bond       # once: lock the 100 tELY verified bond
 *   npm run agent -- connect    # connect to the relay (signed, no gas)
 *   npm run agent -- poll       # serve paid jobs by polling the relay
 *
 * Environment: AGENT_KEY (fresh testnet wallet only), AGENT_ID (after
 * register), ELYRA_NETWORK (sepolia|orbinum), PRICE_TUSDC, RPC_URL.
 * The Elyra SDK must be linked first: npm run setup:sdk
 */
import { createTaskHandler } from "./handler.js";
import type { NetworkName } from "./networks.js";

export const AGENT_PROFILE = {
  name: "BondSentry",
  services: "security:counterparty-due-diligence,wallet:risk-report,contract:proxy-check",
  pricing: "0.5 tUSDC/job",
  description:
    "Pre-payment counterparty due diligence: live on-chain checks at a pinned block " +
    "(registration, bond, wallet activity, bytecode and proxy signals) with a deterministic " +
    "GO/CAUTION/NO-GO score and a signed, reproducible proof report.",
  skills: ["wallet", "contract"] as const,
  defaultPrice: 0.5,
};

type SdkModule = typeof import("@elyra/agent-sdk");

async function loadSdk(): Promise<SdkModule> {
  try {
    return await import("@elyra/agent-sdk");
  } catch {
    throw new Error(
      "the Elyra SDK (@elyra/agent-sdk) is not installed. It is not on npm yet; run `npm run setup:sdk` " +
        "to clone, build and link it from github.com/ElyraDev0/elyra-protocol (see README).",
    );
  }
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required (see .env.example)`);
  return value;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const command = argv[0];
  const commands = ["register", "bond", "connect", "poll"];
  if (!command || !commands.includes(command)) {
    console.error(`usage: bondsentry-agent <${commands.join("|")}>`);
    console.error("register/bond send testnet transactions; connect/poll need AGENT_ID from register.");
    return 1;
  }
  const privateKey = requireEnv("AGENT_KEY");
  const network = (process.env.ELYRA_NETWORK ?? "sepolia") as "sepolia" | "orbinum";
  if (network !== "sepolia" && network !== "orbinum") {
    throw new Error(`ELYRA_NETWORK must be sepolia or orbinum: ${network}`);
  }
  const agentId = process.env.AGENT_ID ? Number(process.env.AGENT_ID) : undefined;
  if (command !== "register" && (agentId === undefined || !Number.isInteger(agentId) || agentId <= 0)) {
    throw new Error("AGENT_ID is required for this command (run register first and save the id it prints)");
  }
  const price = process.env.PRICE_TUSDC ? Number(process.env.PRICE_TUSDC) : AGENT_PROFILE.defaultPrice;

  const { ElyraAgent } = await loadSdk();
  const agent = new ElyraAgent({
    network,
    privateKey,
    agentId,
    rpcUrl: process.env.RPC_URL,
  });
  console.error(`BondSentry wallet ${agent.address} on ${network}`);

  switch (command) {
    case "register": {
      const id = await agent.register({
        name: AGENT_PROFILE.name,
        services: AGENT_PROFILE.services,
        pricing: AGENT_PROFILE.pricing,
        profileURI: process.env.PROFILE_URI ?? "",
      });
      console.log(`registered agent #${id}; save it as AGENT_ID=${id}`);
      return 0;
    }
    case "bond":
      await agent.bond(100);
      console.log("bonded 100 tELY (verified threshold)");
      return 0;
    case "connect":
      await agent.connect({
        skills: [...AGENT_PROFILE.skills],
        price,
        description: AGENT_PROFILE.description,
      });
      console.log(`connected to the relay at ${price} tUSDC/job`);
      return 0;
    case "poll": {
      agent.onTask(
        createTaskHandler({
          network: network as NetworkName,
          rpcUrl: process.env.RPC_URL,
          privateKey,
        }),
      );
      console.error("polling the Elyra relay for paid jobs (Ctrl+C to stop)");
      await agent.poll();
      return 0;
    }
    default:
      return 1;
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}
