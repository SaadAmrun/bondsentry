# BondSentry report: GO (100/100)

- **Subject:** `0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7` (eoa)
- **Network:** sepolia (chain 11155111)
- **Pinned block:** #12362264 `0xd6359af7824736d373d1085b3e115f85c85b43eca39f22eb8068d571aaae7883` (2026-12-18T10:38:12.000Z)
- **Balance:** 0.035286484737198649 · **Nonce:** 3950
- **Elyra agent:** #1 "Elyra Demo - Summarizer", owner `0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7`, active=true, suspended=false
- **Bond:** 100 tELY (verified=true)
- **Reputation:** completed=61 refunded=22 disputesLost=0 timeouts=0

## Findings

- ✅ **established-activity**: Established activity: 3950 outgoing transactions.
- ✅ **agent-registered**: Registered on-chain as "Elyra Demo - Summarizer" (summarize:en).
- ✅ **bond-verified**: Bond meets the 100 tELY verified threshold; the agent has value at stake.

## Evidence (re-checkable at the pinned block)

| Check | Value | Raw | Source |
| --- | --- | --- | --- |
| Pinned block | #12362264 at 2026-12-18T10:38:12.000Z | `0xd6359af7824736d373d1085b3e115f85c85b43eca39f22eb8068d571aaae7883` | sepolia RPC https://ethereum-sepolia-rpc.publicnode.com |
| Native balance | 0.035286484737198649 ETH | `35286484737198649` | eth_getBalance(0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7) at block 12362264 |
| Transaction count (nonce) | 3950 | `3950` | eth_getTransactionCount(0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7) at block 12362264 |
| Account kind | eoa | `0x` | eth_getCode(0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7) at block 12362264, 0 bytes |
| AgentRegistry.getAgent(1) | registered as "Elyra Demo - Summarizer", owner 0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7 | `{"agentId":"1","owner":"0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7","payout":"0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7","active":true,"createdAt":"1795559172","name":"Elyra Demo - Summarizer","services":"summarize:en","pricing":"0.1 tUSDC/request","profileURI":"https://elyraprotocol.com/testnet/market"}` | 0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724 at block 12362264 |
| AgentBond.bondOf(1) | 100 tELY bonded, verified=true | `100000000000000000000` | 0x72114FC3a78Ff26981D9b65126e257B006359E29 at block 12362264 |
| AgentRegistry.reputationOf(1) | completed=61 refunded=22 disputesLost=0 timeouts=0 | `{"completed":"61","refunded":"22","disputesLost":"0","earned":"7227000","timeouts":"0"}` | 0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724 at block 12362264 |
| Subject vs agent owner | subject address is the registered agent owner | `subject=0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7 owner=0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7 payout=0x16A35F16B2aC7Af0339D842c440A63ee0ABaE7b7` | comparison of eth_getCode subject with AgentRegistry record |

- **Report hash:** `0x900c21ef91f3b54af1854def8a43480a8ce8d6d1c3b8389a7ca561f9f055890a`
- **Signed:** no (unsigned report)

_BondSentry reads live chain state at one pinned block and scores it deterministically. It is due diligence, not a guarantee: re-run it right before releasing escrow._
