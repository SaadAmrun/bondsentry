# BondSentry — test results

Dated results for the checks that prove this agent runs. Reproduce them with:

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run check -- --address 0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724 --network sepolia
```

## 2026-12-18 — local test suite

Environment: Node 24, TypeScript strict mode (`strict` +
`noUncheckedIndexedAccess`), zero runtime dependencies.

| Check | Result |
| --- | --- |
| `npm run typecheck` (src + test) | Pass, also passes with the real Elyra SDK linked |
| `npm run build` | Pass |
| `npm test` | **44 tests, 44 pass, 0 fail** |
| Clean-clone simulation (no `node_modules`, no `dist`, no SDK) | `npm install` → typecheck pass → 44/44 tests pass |
| Elyra SDK setup (`npm run setup:sdk`) | SDK cloned, built and linked; `SDK OK: function`; agent entry without a command prints usage and sends nothing |

Test coverage by area: keccak-256 known vectors (empty, `abc`), EIP-55
checksums, secp256k1 signing and recovery (private key 1 vector, RFC 6979,
low-s), function selectors (`owner()`, `totalSupply()`), bytecode opcode walk
skipping PUSH immediates, EIP-1967 proxy slot detection, EIP-7702 delegation
detection, scoring and red flags including hard stops, task/CLI input parsing,
canonical JSON report hashing, report signing/recovery, the Elyra task handler,
and the RPC client against a fake transport (tests only; `src/` has no mocks,
TODOs or placeholders).

## 2026-12-18 — live Sepolia checks

Run against the public Sepolia RPC (`https://ethereum-sepolia-rpc.publicnode.com`),
all reads pinned to one block per report. Full reports are in `examples/`.

### AgentRegistry contract as counterparty

- Address: `0xc7Cfc9d616804EAA354e41c1bb73d5A45e0EC724`
- Verdict: **GO, 100/100** at block **12362259**
- Bytecode: 6,517 bytes, not a proxy (EIP-1967 slots empty)
- `owner()` probe reverted and was recorded as evidence, not a crash
- Report: `examples/sepolia-agent-registry-report.md`

### Elyra agent #1 as counterparty

- Owner wallet: `0x16A3...E7b7`, checked with `--agent-id 1`
- Verdict: **GO, 100/100** at block **12362264**
- Wallet nonce 3,950 (active, funded history)
- Bond: exactly **100 tELY**, `verified=true`, no pending withdrawal
- Reputation: 61 jobs completed, 22 refunded, 0 disputes lost
- Registry owner matches the checked wallet; this also proves the `getAgent`
  tuple decoding is correct against the live chain
- Report: `examples/sepolia-agent-1-report.md`

## Notes

- `@elyra/agent-sdk` and `elyra-agent` both return 404 on npm as of
  2026-12-18, and npm git-subdirectory installs fail because the SDK lives in
  the `sdk/` subfolder of `ElyraDev0/elyra-protocol`. That is why the SDK is an
  optional peer dependency with vendored types plus `npm run setup:sdk`.
- No transactions were sent for any result on this page. Registration, bond
  and relay connection are separate explicit commands in `src/agent.ts`.
