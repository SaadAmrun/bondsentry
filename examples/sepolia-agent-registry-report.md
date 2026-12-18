# BondSentry report: GO (100/100)

- **Subject:** `0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724` (contract)
- **Network:** sepolia (chain 11155111)
- **Pinned block:** #12362264 `0xd6359af7824736d373d1085b3e115f85c85b43eca39f22eb8068d571aaae7883` (2026-12-18T10:38:12.000Z)
- **Balance:** 0 · **Nonce:** 1
- **Bytecode:** 6517 bytes, hash `0xd8176281cbbbe53a2507bfea7d12468a41440b8e4d257f8aedb2cb6d76188c7c`
- **Elyra agent:** not checked (no agent id supplied; registration and bond were not checked)

## Findings

- ℹ️ **agent-checks-skipped**: Agent checks skipped: no agent id supplied; registration and bond were not checked.

## Evidence (re-checkable at the pinned block)

| Check | Value | Raw | Source |
| --- | --- | --- | --- |
| Pinned block | #12362264 at 2026-12-18T10:38:12.000Z | `0xd6359af7824736d373d1085b3e115f85c85b43eca39f22eb8068d571aaae7883` | sepolia RPC https://ethereum-sepolia-rpc.publicnode.com |
| Native balance | 0 ETH | `0` | eth_getBalance(0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724) at block 12362264 |
| Transaction count (nonce) | 1 | `1` | eth_getTransactionCount(0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724) at block 12362264 |
| Account kind | contract | `0xd8176281cbbbe53a2507bfea7d12468a41440b8e4d257f8aedb2cb6d76188c7c` | eth_getCode(0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724) at block 12362264, 6517 bytes |
| EIP-1967 proxy slots | no implementation/beacon slot set | `implementation=0x0000000000000000000000000000000000000000000000000000000000000000 admin=0x0000000000000000000000000000000000000000000000000000000000000000 beacon=0x0000000000000000000000000000000000000000000000000000000000000000` | eth_getStorageAt(0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724) at block 12362264 |
| owner() probe | no readable owner(): execution reverted | `execution reverted` | eth_call owner() on 0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724 at block 12362264 |

- **Report hash:** `0x0c31c1b407e32cafa586ae646d07959b307870f30dc5c33086dc3a64cf8d7774`
- **Signed:** no (unsigned report)

_BondSentry reads live chain state at one pinned block and scores it deterministically. It is due diligence, not a guarantee: re-run it right before releasing escrow._
