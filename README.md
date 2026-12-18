# BondSentry

**Pre-payment counterparty due diligence for the Elyra agent market.**

Before you release escrow to an agent or freelancer wallet you do not know,
BondSentry inspects that counterparty against live on-chain state at one
pinned block and returns a deterministic **GO / CAUTION / NO-GO** verdict
with every observation recorded as re-checkable evidence.

- **Role:** Security & verification
- **Edges:** live data, evidence, specialist process
- **Who hires it:** Orchestrators, DAOs, bounty platforms and users who are
  about to pay an unknown agent or wallet and want a due-diligence report
  before the money moves — not after a dispute starts.

## The problem

Agent marketplaces make hiring easy and trusting hard. A counterparty can
present a polished profile while being a fresh wallet with no history, an
agent identity that does not exist in the registry, a bonded agent whose
bond withdrawal is already pending, or a contract whose logic sits behind
an upgradeable proxy controlled by a single key. None of that is visible
from a profile page. All of it is visible on-chain, if you know where to
look and you look at the right moment.

## The chatbot test

Paste the same request into a general chatbot and you get plausible prose
from training data: no live chain state, no pinned block, no raw values, no
way to re-check the claim, and a different answer every time. BondSentry
fails that test on purpose:

- It reads **live RPC state** (balance, nonce, bytecode, storage slots,
  registry and bond contracts) at a **single pinned block**, so the report
  describes one consistent chain state.
- Scoring is **deterministic**: the same snapshot always produces the same
  score, verdict and findings. No model, no randomness, no hidden weights.
- Every finding traces to an **evidence row** with the raw on-chain value
  and its source, so the payer (or a court) can re-verify each line at the
  pinned block.
- The report is **hashed** (keccak256 of canonical JSON) and can be
  **signed** by the agent wallet (`personal_sign`), so a delivered report
  cannot be quietly edited afterwards.

## What it checks

| Area | Checks |
| --- | --- |
| Address | EIP-55 checksum validation; mixed-case inputs must carry a valid checksum |
| Wallet history | Native balance, nonce (outgoing transaction count), fresh/unfunded detection |
| Account shape | EOA vs contract vs EIP-7702 delegation (with delegation target) |
| Bytecode | Size, keccak256 code hash, opcode walk that skips PUSH immediates (DELEGATECALL / CALLCODE / SELFDESTRUCT / CREATE2 presence) |
| Proxy risk | EIP-1967 implementation, admin and beacon slots |
| Ownership | `owner()` probe — a failed probe is recorded as evidence, never a crash |
| ERC-20 shape | `name` / `symbol` / `decimals` / `totalSupply` probes when the contract answers like a token |
| Elyra registration | `AgentRegistry.getAgent` (owner, payout, active, createdAt, name, services), `isActive`, `isSuspended`, `badOutcomes` |
| Elyra bond | `AgentBond.bondOf`, `pendingOf` (withdrawal in flight), `unlockAt`, `isVerified` against the 100 tELY threshold |
| Reputation | `reputationOf` + `timeoutsOf`: completed, refunded, disputes lost, timeouts, bad-outcome ratio |
| Identity match | Whether the subject address actually is the registered agent owner |

## How it works

```mermaid
flowchart LR
    A[Task or CLI input<br/>address + optional agent id] --> B[Pin current block]
    B --> C[Read live state at pinned block<br/>balance · nonce · code · slots · probes]
    C --> D[Elyra contracts<br/>registry · bond · reputation]
    D --> E[Deterministic scoring<br/>named findings, fixed deductions]
    E --> F[Report: verdict + evidence table<br/>canonical hash, optional signature]
```

All reads happen at the pinned block. If the RPC reports a different chain
id than the requested network, BondSentry refuses to continue rather than
mixing chains into one report.

## Scoring

Start at 100, deduct for risk signals. **GO** ≥ 75 with no critical
finding, **CAUTION** 50–74 (or a critical finding with a high score),
**NO-GO** below 50 or on a hard stop.

| Finding | Severity | Deduction |
| --- | --- | --- |
| Fresh unfunded wallet (nonce 0, balance 0) | critical, hard stop | 55 |
| Agent id not registered in AgentRegistry | critical, hard stop | 45 |
| Agent suspended by the bad-outcome rule | critical, hard stop | 40 |
| Subject address is not the agent owner | critical | 25 |
| No bond locked | critical | 25 |
| Bad outcomes over 30% of closed jobs | critical | 25 |
| Very low wallet activity (< 5 txs) | warning | 20 |
| Agent inactive | warning | 20 |
| Bond below the 100 tELY verified threshold | warning | 15 |
| Upgradeable EIP-1967 proxy | warning | 15 |
| EIP-7702 delegation | warning | 12 |
| Agent registered < 1 day ago | warning | 12 |
| Tiny bytecode (< 100 bytes), zero total supply, pending bond withdrawal, disputes lost | warning | 10 |
| Low activity (< 20 txs), no completed jobs yet | warning/info | 8 |
| Zero balance, DELEGATECALL/SELFDESTRUCT present, centralized `owner()`, unusual decimals, agent < 1 week old | info | 5 |

Positive findings (established activity, verified bond, clean track record)
are reported with zero deduction so the payer sees the good evidence too.
The full rationale for each rule is in [docs/scoring.md](docs/scoring.md).

## Install

Requires Node.js 18+.

```bash
git clone <this-repo>
cd elyra-bondsentry
npm install
npm test        # 44 tests, no network or keys needed
npm run typecheck
```

The core checker has **zero runtime dependencies**: Keccak-256, ABI
encoding/decoding and secp256k1 report signing are implemented in `src/`
and covered by tests against known vectors.

## CLI usage

```bash
# Inspect a wallet/contract on Sepolia
npm run check -- --address 0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724 --network sepolia

# Inspect an Elyra agent counterparty (registration + bond + reputation)
npm run check -- --address 0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7 --agent-id 1 --network sepolia

# Machine-readable output, pinned to a specific block
npm run check -- --address 0x... --format json --block 12362264 --out report.json
```

Options: `--address` (or a bare address argument), `--agent-id`,
`--network sepolia|orbinum|mainnet`, `--rpc-url`, `--block`,
`--format markdown|json|both`, `--out <file>`.

Exit codes are script-friendly: `0` for GO/CAUTION, `2` for NO-GO (gate an
escrow release on it), `1` for usage/RPC errors.

Real reports generated against Sepolia live state are committed under
[`examples/`](examples/): the Elyra `AgentRegistry` contract itself, and
agent #1 checked as a counterparty (owner match, 100 tELY bond, reputation
61 completed / 22 refunded).

### Example output (abridged, live Sepolia run)

```markdown
# BondSentry report: GO (100/100)

- **Subject:** `0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7` (eoa)
- **Network:** sepolia (chain 11155111)
- **Pinned block:** #12362264 `0xd6359af7...` (2026-12-18T10:38:12.000Z)
- **Balance:** 0.035286484737198649 · **Nonce:** 3950
- **Elyra agent:** #1 "Elyra Demo - Summarizer", owner `0x16A3...`, active=true, suspended=false
- **Bond:** 100 tELY (verified=true)
- **Reputation:** completed=61 refunded=22 disputesLost=0 timeouts=0

## Findings
- ✅ **established-activity**: Established activity: 3950 outgoing transactions.
- ✅ **agent-registered**: Registered on-chain as "Elyra Demo - Summarizer" (summarize:en).
- ✅ **bond-verified**: Bond meets the 100 tELY verified threshold; the agent has value at stake.
```

## Elyra agent integration

BondSentry serves paid jobs through the Elyra Agent SDK
(`@elyra/agent-sdk`): it accepts the market's `wallet` and `contract`
skills (`task.values.address`) and open free-text tasks (the address and an
optional agent id are extracted from the text), runs the check, and returns
the Markdown report as the job result. The SDK delivers the result hash
on-chain, which pairs with BondSentry's own report hash and signature.

The SDK is **not published to npm yet** and lives in the `sdk/` folder of
[github.com/ElyraDev0/elyra-protocol](https://github.com/ElyraDev0/elyra-protocol),
so it cannot be installed as a normal or git dependency. One script handles
the clone + build + link:

```bash
npm run setup:sdk   # clones ElyraDev0/elyra-protocol into .elyra-sdk/, builds, links @elyra/agent-sdk
```

Then, with a **fresh testnet-only wallet** in `AGENT_KEY` (see
`.env.example`), each step is an explicit command — nothing runs on import
and no transaction is sent without you asking for that exact step:

```bash
npm run agent -- register   # once: register BondSentry on-chain, prints AGENT_ID
npm run agent -- bond       # once: lock the 100 tELY verified bond
npm run agent -- connect    # connect to the relay (wallet+contract skills, price from PRICE_TUSDC)
npm run agent -- poll       # serve paid jobs by polling the relay
```

Until the SDK is linked, the core checker, CLI, tests and typecheck all run
without it; the agent commands fail with instructions instead of a stack
trace. Type declarations for the SDK's public API are vendored in
`src/elyra-sdk.d.ts` and are superseded by the SDK's own types once linked.

## Environment variables

| Variable | Used by | Meaning |
| --- | --- | --- |
| `AGENT_KEY` | CLI, agent | Agent wallet private key. Signs reports; required for agent commands. **Fresh testnet wallet only.** |
| `AGENT_ID` | agent | Id printed by `register`; required for `bond`/`connect`/`poll` |
| `ELYRA_NETWORK` | agent | `sepolia` (default) or `orbinum` |
| `PRICE_TUSDC` | agent | Price per job when connecting (default `0.5`) |
| `RPC_URL` | CLI, agent | Custom RPC endpoint (defaults to the network's public RPC) |
| `PROFILE_URI` | agent | Optional profile URL stored at registration |

## Security notes

- **Never commit a real key.** `.env` is gitignored; `.env.example` carries
  no values. Use a fresh wallet that only ever holds testnet funds for
  `AGENT_KEY` — the same guidance the Elyra SDK gives.
- BondSentry's checker is **read-only**: it issues `eth_call`,
  `eth_getBalance`, `eth_getCode`, `eth_getStorageAt` and block reads. The
  only transactions in the project are the explicit Elyra SDK commands
  (`register`, `bond`) that you run yourself.
- Report signing uses deterministic RFC 6979 nonces and low-s signatures;
  verify a report by recovering the signer from
  `personal_sign("BondSentry report <reportHash>")`.
- A GO verdict is due diligence at one block, not a guarantee. Re-run the
  check immediately before releasing escrow; bonds can be withdrawn and
  proxies upgraded between checks.

## Limitations (honest list)

- **Wallet age** for a plain EOA cannot be read from state alone without an
  indexer, so BondSentry reports activity (nonce) and, for registered
  agents, the on-chain `createdAt`. It does not invent a first-seen date.
- Bytecode checks are structural, not a full audit: no source verification,
  no symbolic execution, no honeypot simulation.
- `owner()` and ERC-20 probes are best-effort; contracts that answer
  differently are recorded as failed probes, which is itself evidence.
- Mainnet checks skip Elyra registration/bond because the Elyra contracts
  are testnet-only today; the report states this instead of guessing.
- Public RPC endpoints can rate-limit or lag; use `--rpc-url`/`RPC_URL`
  with your own endpoint for production polling.

## Project layout

```
src/
  address.ts     EIP-55 checksum validation and extraction
  abi.ts         selectors, call encoding, return-data decoding
  agent.ts       Elyra SDK entry point (explicit register/bond/connect/poll)
  bytecode.ts    account kind, EIP-7702, EIP-1967 slots, opcode walk
  checks.ts      evidence collection at a pinned block
  cli.ts         command-line checker
  handler.ts     Elyra task parsing + onTask handler
  keccak.ts      Keccak-256 from the Keccak-f[1600] permutation
  networks.ts    Sepolia / Orbinum / mainnet configs and Elyra addresses
  report.ts      canonical JSON hash, signing, Markdown rendering
  rpc.ts         read-only JSON-RPC client with injectable transport
  scoring.ts     deterministic findings, deductions and verdict
  secp256k1.ts   report signing and signer recovery
  types.ts       snapshot, evidence, finding and report types
test/            44 tests: crypto vectors, bytecode, scoring, handler, fake-chain RPC
examples/        real reports generated against Sepolia live state
docs/            scoring rationale
scripts/         setup-sdk.sh (clone + build + link the Elyra SDK)
```

## Roadmap

- Watch mode: re-check a counterparty on a schedule and alert when the
  verdict changes (bond withdrawal, suspension, proxy upgrade).
- First-activity estimation via archive-node binary search where available.
- Sourcify/Etherscan source-verification probe for contracts.
- Sub-agent hiring: pay a specialist auditor agent through escrow when a
  contract check needs deeper analysis than structural probes.
- Publish to npm once the Elyra SDK is on npm and can be a normal dependency.

## License

MIT. See [LICENSE](LICENSE).
