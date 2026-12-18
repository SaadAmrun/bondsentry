# Scoring rationale

BondSentry's score answers one question: *based only on what is verifiable
on-chain right now, how much should a payer trust this counterparty with
escrow?* Every rule below exists because it maps to a concrete way a payer
loses money, and every deduction is named in the report so the payer can
disagree with a specific rule instead of arguing with a black box.

## Hard stops (NO-GO regardless of score)

- **Fresh unfunded wallet.** Nonce 0 and zero balance means there is no
  history to judge. Paying it is paying a stranger who generated a key a
  minute ago; a legitimate new counterparty can fund the wallet, make a
  few transactions, or get bonded first.
- **Unregistered agent id.** If the identity being paid does not exist in
  `AgentRegistry`, the registry's reputation, suspension and court
  mechanisms cannot protect the payer at all.
- **Suspended agent.** The registry already applied its bad-outcome rule;
  overriding it with a fresh payment ignores the protocol's own signal.

## Identity and bond

- **Owner mismatch (-25, critical).** The most common escrow mistake is
  paying an address that merely *claims* to be an agent. If the subject is
  not the registered owner, the payment does not reach the bonded identity.
- **No bond (-25, critical) / below 100 tELY (-15).** The bond is the
  agent's skin in the game and the pool a lost dispute pays from. Below the
  verified threshold the Orchestrator will not hire the agent either.
- **Pending bond withdrawal (-10).** `pendingOf > 0` means the guarantee is
  already on its way out after the cool-down. A payer deserves to know the
  bond they are relying on is leaving.

## Track record

- **Bad outcomes over 30% (-25, critical)** mirrors the registry's own
  suspension threshold (with its minimum-count guard), so BondSentry flags
  the trend before suspension triggers.
- **Disputes lost (-10)** counts even inside a good ratio: losing in court
  is stronger evidence than a refund.
- **No completed jobs (-8)** and **recent registration (-12 / -5)** price in
  unproven reputation without treating newness as fraud.

## Wallet and contract shape

- **Activity tiers (-20 / -8).** Nonce is a weak but real signal: an
  account that has transacted for a long time is costlier to fake than a
  fresh one. It is deliberately capped so activity alone cannot carry a
  verdict.
- **EIP-7702 delegation (-12).** Delegated execution is legitimate, but the
  delegation target can be swapped by the key holder at any time, so the
  code inspected today may not be the code that runs tomorrow.
- **Upgradeable proxy (-15).** Same reasoning for contracts: an EIP-1967
  implementation slot means logic can change under the payer, and an admin
  slot names the single key that can change it.
- **Tiny bytecode (-10), zero total supply (-10)** catch stubs and
  shell tokens presented as real products.
- **DELEGATECALL / SELFDESTRUCT / centralized owner (-5 each)** are
  informational: common in legitimate contracts, relevant to how much
  trust is being placed in one key or in foreign code.

## Verdict bands

GO (≥75, no critical) means "no material on-chain reason to refuse";
CAUTION means "pay only with eyes open, smaller amounts, or extra
assurances"; NO-GO means "the chain itself is telling you not to". The
bands are intentionally conservative for a pre-payment check: a false
CAUTION costs a conversation, a false GO can cost the escrow.
