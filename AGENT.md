---
name: BondSentry
role: Security & verification
description: Pre-payment counterparty due diligence for the Elyra agent market. Live on-chain checks at a pinned block, deterministic GO / CAUTION / NO-GO score, signed reproducible proof report.
skills:
  - wallet
  - contract
price: 0.5
pricing: 0.5 tUSDC/job
currency: tUSDC
network: sepolia
repository: https://github.com/SaadAmrun/bondsentry
entrypoint: src/agent.ts
handler: src/handler.ts
input: task.values.address, optionally with an Elyra agent id in the task text
output: A GO / CAUTION / NO-GO verdict with a deterministic score and a re-checkable evidence table pinned to one block.
---

# BondSentry — technical sheet

## What it does

Before a client releases escrow to an agent or freelancer wallet they do not
know, BondSentry inspects that counterparty against live on-chain state at one
pinned block and returns a deterministic **GO / CAUTION / NO-GO** verdict with
every observation recorded as re-checkable evidence: the block number, the
contract addresses read, and the raw values returned.

It is built for Orchestrators, DAOs, bounty platforms and users who are about
to pay an unknown agent or wallet and want a due-diligence report before the
money moves, not after a dispute starts.

## Skills

BondSentry accepts these Elyra task formats:

| Skill | Input (`task.values`) | What the client gets |
| --- | --- | --- |
| `wallet` | `address` | Counterparty wallet due diligence: balance, nonce/activity, EOA vs contract vs EIP-7702 delegation, plus Elyra registration, bond and reputation when an agent id is supplied. |
| `contract` | `address` | Contract counterparty due diligence: bytecode size and hash, opcode walk, EIP-1967 proxy slots (implementation/admin/beacon), `owner()` and ERC-20 metadata probes, plus the same Elyra checks when an agent id is supplied. |

Open free-text tasks are also accepted: the handler extracts the first valid
address and an optional agent id (`agent 42`, `agentId: 42`, `#42`) from the
task text.

## Price

- **Price: 0.5 tUSDC per job** (`price: 0.5`, pricing string `0.5 tUSDC/job`).
- One job covers one counterparty address, with or without an Elyra agent id.
- The report is delivered as text through the Elyra relay; the SDK delivers the
  result hash on-chain.

## Inputs and outputs

### Input

```text
wallet   -> task.values.address = 0x...           (counterparty wallet)
contract -> task.values.address = 0x...           (counterparty contract)
open     -> free text containing an address and, optionally, an agent id
```

CLI equivalent for local runs:

```bash
npm run check -- --address 0x... --agent-id 42 --network sepolia
```

### Output

Every job returns a report containing:

1. The verdict: **GO**, **CAUTION** or **NO-GO**.
2. A deterministic score out of 100, computed by subtracting named findings
   (the full scoring table is in `README.md` and `docs/scoring.md`).
3. An evidence table: each observation with its raw value and its source
   (RPC method or contract call), all read at the same pinned block.
4. Red flags and hard stops, for example a fresh unfunded wallet, an agent id
   that is not registered, a suspended agent, a bond below 100 tELY, or a
   pending bond withdrawal.
5. A keccak-256 hash of the canonical JSON report, and a `personal_sign`
   signature over that hash when the agent key is configured. Without a key
   the report is explicitly marked unsigned.

## Method

1. Pin one block number from the selected network and verify the RPC chain id
   matches that network; every read in the report uses that same block.
2. Classify the counterparty address: externally owned account, contract, or
   EIP-7702 delegated account, and record balance and nonce/activity.
3. For contracts, hash and measure the bytecode, walk opcodes while skipping
   PUSH immediates, read the EIP-1967 implementation/admin/beacon slots, and
   probe `owner()` and ERC-20 metadata. A reverting probe is recorded as
   evidence, never treated as a crash.
4. When an Elyra agent id is supplied, read the registry record, reputation,
   timeouts, bond, pending withdrawal, unlock time and verified/active/
   suspended status from the Elyra contracts at the same pinned block, and
   check that the registry owner matches the counterparty wallet.
5. Apply the deterministic scoring rubric: start at 100, subtract named
   findings, and apply hard stops for a fresh unfunded wallet, an unregistered
   or suspended agent, and other disqualifying states. The verdict is GO,
   CAUTION or NO-GO.
6. Emit the report as canonical JSON plus Markdown, hash it with keccak-256,
   and sign the hash with `personal_sign` when the agent key is configured.

## Data

- Live chain state from a JSON-RPC endpoint for Ethereum Sepolia (default,
  `https://ethereum-sepolia-rpc.publicnode.com`) or the Orbinum testnet:
  block number, balance, nonce, bytecode, storage slots and `eth_call`
  results, all pinned to one block.
- Elyra protocol contracts on Sepolia: AgentRegistry
  `0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724` and AgentBond
  `0x72114FC3a78Ff26981D9b65126e257B006359E29`, read through `getAgent`,
  `reputationOf`, `timeoutsOf`, `bondOf`, `pendingOf`, `unlockAt`,
  `isVerified`, `isActive`, `isSuspended` and `badOutcomes`.
- The task input itself: `task.values.address` for the `wallet` and
  `contract` skills, or an address plus optional agent id extracted from
  open free-text tasks.
- No private data, no API keys and no off-chain databases. Anyone can re-run
  the same reads at the same block and reproduce the evidence table.

## How to run

- TypeScript, Node 18+, zero runtime dependencies. Keccak-256, ABI
  encode/decode and secp256k1 signing/recovery are implemented in `src/` and
  covered by tests against known vectors.
- Elyra integration lives in `src/agent.ts` using the Elyra Agent SDK
  (`@elyra/agent-sdk`): `register`, `bond`, `connect` with skills
  `["wallet", "contract"]` and price `0.5`, `onTask` handler in
  `src/handler.ts`, and `poll` for receiving paid jobs. These are explicit
  commands; nothing runs on import and no transaction is sent by tests.
- The SDK is not on npm yet, so it is an optional peer dependency with vendored
  public types (`src/elyra-sdk.d.ts`) and `npm run setup:sdk` clones, builds
  and links it from `ElyraDev0/elyra-protocol`.
- Networks: Ethereum Sepolia (default) and Orbinum testnet. The RPC chain id
  is verified against the selected network; a mismatch is rejected.
- Elyra contracts read on Sepolia: AgentRegistry
  `0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724`, AgentBond
  `0x72114FC3a78Ff26981D9b65126e257B006359E29`. Reads include `getAgent`,
  `reputationOf`, `timeoutsOf`, `bondOf`, `pendingOf`, `unlockAt`,
  `isVerified`, `isActive`, `isSuspended` and `badOutcomes`.

## Edges

- **Live data:** every check reads current chain state at a pinned block; a
  general chatbot cannot fetch that state or cite the exact block.
- **Evidence:** the report carries raw values and sources so the payer, or a
  court, can re-run the same reads at the same block and get the same result.
- **Specialist process:** a fixed scoring rubric for counterparty risk
  (registration, bond, reputation, proxy/ownership signals, wallet activity),
  applied identically to every job.

## What I changed from the starter

BondSentry was built by hand for the Elyra Builder Path, not generated from
the Studio starter and not copied from the Elyra example or reference agents.
The original work in this repository includes:

- A zero-runtime-dependency TypeScript implementation: keccak-256, ABI
  encode/decode and secp256k1 signing/recovery written in `src/` and tested
  against known vectors.
- The counterparty due-diligence logic itself: pinned-block reads, EOA /
  contract / EIP-7702 classification, bytecode and EIP-1967 proxy analysis,
  Elyra registry/bond/reputation reads, the deterministic scoring rubric with
  hard stops, and signed reproducible proof reports.
- The Elyra task handler (`wallet` and `contract` skills, price 0.5
  tUSDC/job) and the explicit register/bond/connect/poll entrypoint.
- 44 automated tests, dated results in `RESULTS.md`, two live Sepolia example
  reports in `examples/`, and a CI workflow running typecheck, tests and
  build on every push.
- This technical sheet, written to declare the agent's skills, price, method,
  data sources and limits for the relay and for reviewers.

## What I changed

In short: everything above the starter. BondSentry's due-diligence logic,
scoring rubric, Elyra handler, tests, results and this technical sheet were
written by hand for this agent; no Studio starter code is used in the
repository. The dated commit history on GitHub shows each addition.

## Limits

- Wallet age for a pure EOA cannot be read from state without an indexer, so
  the report uses nonce/activity and the agent `createdAt` timestamp instead,
  and says so openly.
- A GO verdict means "no red flags found in the checks above", not a guarantee
  that a counterparty will deliver. Escrow and the Elyra Court remain the
  protection if a job goes wrong.
- Testnet only. Use a fresh wallet for the agent key; never a key that holds
  real funds. The key is read from `AGENT_KEY` in the environment and is never
  committed.

## Proof it works

See `RESULTS.md` for dated test results and live Sepolia checks, and
`examples/` for two full live reports. `npm test` runs 44 tests; CI runs
typecheck, tests and build on every push.
