## What it does
BondSentry provides pre‑payment counterparty due diligence for Elyra clients. It delivers a deterministic 0‑100 risk score, a GO/CAUTION/NO‑GO verdict, and a Markdown+JSON evidence report that includes pinned‑block Sepolia on‑chain evidence such as wallet history, activity, counterparty spread, value flow, contract verification, and holder concentration where available. The report is accompanied by a canonical‑JSON SHA‑256 hash and can be optionally signed.

## Method
1. Parse the request string to extract an Ethereum address and an optional block tag.
2. Query the Sepolia JSON‑RPC endpoint for balance, nonce, code, and storage slots.
3. Detect address type (EOA, Contract, EIP‑7702) and gather contract‑specific data (implementation, admin, beacon, owner function, ERC‑20 metadata).
4. Compute a risk score based on on‑chain activity, contract verification, and holder concentration.
5. Generate a verdict (GO, CAUTION, NO‑GO) and a detailed evidence table.
6. Produce a Markdown report and a canonical‑JSON representation, then compute its SHA‑256 hash.

## Data
The agent uses only public on‑chain data from Sepolia via the JSON‑RPC endpoint specified in `process.env.RPC_URL`. No off‑chain or private data is accessed.

## What I changed from the starter
- Implemented full on‑chain data extraction in `data.ts`.
- Added deterministic scoring logic in `method.ts`.
- Created a comprehensive evidence report generator in `report.ts`.
- Updated tests in `test.ts` to cover new functionality.
- Built the agent entry point in `agent.ts`.

## Limits
- The agent only works on Sepolia; it cannot process mainnet or other testnets.
- It does not perform identity verification or legal checks.
- Thin or new wallets may be flagged as CAUTION due to limited data.
- The scoring algorithm is a simple heuristic and may not capture all risk factors.

## Skills
wallet, contract

## Price
0.5 tUSDC per job

## Inputs and outputs
**Inputs**: wallet or contract address (and optional context such as a block tag).

**Outputs**: 
- Verdict (GO, CAUTION, NO‑GO)
- Score (0‑100)
- Evidence table pinned to a block
- Flags (hard red flags)
- Report hash (canonical‑JSON SHA‑256)

## How to run
1. Copy `.env.example` to `.env` and set `RPC_URL` to a Sepolia JSON‑RPC endpoint.
2. Run `npm install` to install dependencies.
3. Execute `npm test` to run the test suite.
4. Start the agent with `npm start`.

The agent will listen for requests and return the evidence report as described above.

## What I changed

All five modules (data.ts, method.ts, report.ts, test.ts, agent.ts) were built for BondSentry, with skills wallet and contract declared in agent.ts at 0.5 tUSDC per job.
