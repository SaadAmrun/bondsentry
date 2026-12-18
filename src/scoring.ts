/**
 * Deterministic scoring. Same snapshot in, same score out — no model, no
 * randomness, no hidden weights. Every deduction is a named finding so the
 * payer can see exactly why the verdict came out the way it did.
 *
 * Start at 100, deduct for risk signals. GO >= 75 with no critical finding,
 * CAUTION 50-74 (or a critical finding with a high score), NO-GO below 50
 * or when a hard-stop condition holds (unregistered/suspended agent, or a
 * completely fresh unfunded wallet with no history to judge).
 */
import { addressesEqual, isZeroAddress } from "./address.js";
import type { ChainSnapshot, Finding, ScoreResult, Verdict } from "./types.js";

const VERIFIED_BOND_WEI = 100n * 10n ** 18n; // 100 tELY, the Elyra verified threshold
const DAY_SECONDS = 86_400n;

export function scoreSnapshot(snapshot: ChainSnapshot): ScoreResult {
  const findings: Finding[] = [];
  const add = (finding: Finding) => findings.push(finding);
  const balance = BigInt(snapshot.balanceWei);
  const nonce = BigInt(snapshot.nonce);
  const blockTime = BigInt(snapshot.blockTimestamp);
  let hardStop = false;

  // ---- wallet history -----------------------------------------------------
  if (snapshot.kind === "eoa" && nonce === 0n && balance === 0n) {
    hardStop = true;
    add({
      id: "fresh-unfunded-wallet",
      severity: "critical",
      deduction: 55,
      message:
        "Fresh, unfunded wallet: nonce 0 and zero balance. There is no on-chain history to judge, so escrow should not be released to it on trust alone.",
    });
  } else if (snapshot.kind !== "contract") {
    if (nonce < 5n) {
      add({
        id: "very-low-activity",
        severity: "warning",
        deduction: 20,
        message: `Very low activity: only ${nonce} outgoing transactions.`,
      });
    } else if (nonce < 20n) {
      add({
        id: "low-activity",
        severity: "warning",
        deduction: 8,
        message: `Low activity: ${nonce} outgoing transactions.`,
      });
    } else {
      add({
        id: "established-activity",
        severity: "positive",
        deduction: 0,
        message: `Established activity: ${nonce} outgoing transactions.`,
      });
    }
    if (balance === 0n && nonce > 0n) {
      add({
        id: "zero-balance",
        severity: "info",
        deduction: 5,
        message: "Zero native balance at the pinned block (may be drained or simply not funded here).",
      });
    }
  }

  // ---- account shape ------------------------------------------------------
  if (snapshot.kind === "eip7702-delegated") {
    add({
      id: "eip7702-delegation",
      severity: "warning",
      deduction: 12,
      message: `EIP-7702 delegated account: execution is delegated to ${snapshot.delegationTarget}, and the delegation can be changed by the key holder at any time.`,
    });
  }
  if (snapshot.kind === "contract") {
    if (snapshot.codeSizeBytes < 100) {
      add({
        id: "tiny-bytecode",
        severity: "warning",
        deduction: 10,
        message: `Tiny runtime bytecode (${snapshot.codeSizeBytes} bytes): likely a minimal proxy/clone or a stub, not a full implementation.`,
      });
    }
    if (snapshot.proxy.isProxy) {
      add({
        id: "upgradeable-proxy",
        severity: "warning",
        deduction: 15,
        message: `EIP-1967 proxy: logic lives in implementation ${snapshot.proxy.implementation ?? snapshot.proxy.beacon} and can be upgraded${snapshot.proxy.admin ? ` by admin ${snapshot.proxy.admin}` : ""}. What you inspected today may not be what runs tomorrow.`,
      });
    }
    if (snapshot.opcodes.delegatecall && !snapshot.proxy.isProxy) {
      add({
        id: "delegatecall-present",
        severity: "info",
        deduction: 5,
        message: "Bytecode contains DELEGATECALL: the contract can execute foreign code in its own storage context.",
      });
    }
    if (snapshot.opcodes.selfdestruct) {
      add({
        id: "selfdestruct-present",
        severity: "info",
        deduction: 5,
        message: "Bytecode contains SELFDESTRUCT (post-Cancun it only moves funds in most cases, but its presence is worth noting).",
      });
    }
    if (snapshot.owner.ok && snapshot.owner.value && !isZeroAddress(snapshot.owner.value)) {
      add({
        id: "centralized-owner",
        severity: "info",
        deduction: 5,
        message: `Contract exposes owner() = ${snapshot.owner.value}: a single key likely controls privileged functions.`,
      });
    }
    if (snapshot.erc20) {
      if (snapshot.erc20.totalSupply === "0") {
        add({
          id: "zero-total-supply",
          severity: "warning",
          deduction: 10,
          message: "ERC-20-shaped contract with totalSupply 0: nothing is actually issued.",
        });
      }
      if (snapshot.erc20.decimals !== null && snapshot.erc20.decimals > 18) {
        add({
          id: "unusual-decimals",
          severity: "info",
          deduction: 5,
          message: `Unusual ERC-20 decimals value: ${snapshot.erc20.decimals}.`,
        });
      }
    }
  }

  // ---- Elyra agent registration, bond, reputation -------------------------
  const agent = snapshot.agent;
  if (agent.requestedId !== null && agent.registration !== null) {
    if (!agent.registration.ok || !agent.registration.value) {
      hardStop = true;
      add({
        id: "agent-not-registered",
        severity: "critical",
        deduction: 45,
        message: `Agent #${agent.requestedId} is not registered in AgentRegistry (or the record is unreadable): ${agent.registration.error}. Do not pay an agent identity that does not exist on-chain.`,
      });
    } else {
      const reg = agent.registration.value;
      add({
        id: "agent-registered",
        severity: "positive",
        deduction: 0,
        message: `Registered on-chain as "${reg.name}" (${reg.services || "no services listed"}).`,
      });
      if (!addressesEqual(snapshot.subject, reg.owner)) {
        add({
          id: "owner-mismatch",
          severity: "critical",
          deduction: 25,
          message: `Subject address is not the agent owner. Owner is ${reg.owner}, payout is ${reg.payout}. Paying the subject does not pay the registered agent.`,
        });
      }
      const ageSeconds = blockTime - BigInt(reg.createdAt);
      if (ageSeconds < DAY_SECONDS) {
        add({
          id: "agent-very-new",
          severity: "warning",
          deduction: 12,
          message: "Agent registered less than a day ago: no track record can exist yet.",
        });
      } else if (ageSeconds < 7n * DAY_SECONDS) {
        add({
          id: "agent-new",
          severity: "info",
          deduction: 5,
          message: "Agent registered less than a week ago.",
        });
      }
      if (agent.isSuspended) {
        hardStop = true;
        add({
          id: "agent-suspended",
          severity: "critical",
          deduction: 40,
          message: "Agent is suspended by the registry's automatic bad-outcome rule.",
        });
      } else if (agent.isActive === false) {
        add({
          id: "agent-inactive",
          severity: "warning",
          deduction: 20,
          message: "Agent is switched inactive by its owner.",
        });
      }

      if (agent.bond) {
        const bond = BigInt(agent.bond.bondWei);
        if (bond === 0n) {
          add({
            id: "no-bond",
            severity: "critical",
            deduction: 25,
            message: "No bond locked. The agent has nothing at stake if it takes escrow and disappears.",
          });
        } else if (bond < VERIFIED_BOND_WEI) {
          add({
            id: "bond-below-verified",
            severity: "warning",
            deduction: 15,
            message: `Bond is below the 100 tELY verified threshold (${agent.bond.bondWei} wei locked).`,
          });
        } else {
          add({
            id: "bond-verified",
            severity: "positive",
            deduction: 0,
            message: "Bond meets the 100 tELY verified threshold; the agent has value at stake.",
          });
        }
        if (BigInt(agent.bond.pendingWei) > 0n) {
          add({
            id: "bond-withdrawal-pending",
            severity: "warning",
            deduction: 10,
            message: `A bond withdrawal is pending (${agent.bond.pendingWei} wei, unlock at ${agent.bond.unlockAt}): the guarantee behind this agent is on its way out.`,
          });
        }
      }

      if (agent.reputation) {
        const completed = BigInt(agent.reputation.completed);
        const bad =
          BigInt(agent.reputation.refunded) +
          BigInt(agent.reputation.disputesLost) +
          BigInt(agent.reputation.timeouts);
        const total = completed + bad;
        if (total > 0n && bad * 10_000n > 3_000n * total) {
          add({
            id: "bad-outcome-ratio",
            severity: "critical",
            deduction: 25,
            message: `Bad outcomes are ${bad} of ${total} closed jobs (over 30%): refunds, lost disputes or timeouts dominate the record.`,
          });
        } else if (BigInt(agent.reputation.disputesLost) > 0n) {
          add({
            id: "disputes-lost",
            severity: "warning",
            deduction: 10,
            message: `Agent has lost ${agent.reputation.disputesLost} dispute(s) in the Elyra Court.`,
          });
        }
        if (completed >= 10n && bad === 0n) {
          add({
            id: "clean-track-record",
            severity: "positive",
            deduction: 0,
            message: `Clean track record: ${completed} completed jobs, no bad outcomes.`,
          });
        } else if (completed === 0n) {
          add({
            id: "no-completed-jobs",
            severity: "info",
            deduction: 8,
            message: "No completed paid jobs yet: reputation is unproven.",
          });
        }
      }
    }
  } else if (agent.skippedReason) {
    add({
      id: "agent-checks-skipped",
      severity: "info",
      deduction: 0,
      message: `Agent checks skipped: ${agent.skippedReason}.`,
    });
  }

  const deductions = findings.reduce((sum, f) => sum + f.deduction, 0);
  const score = Math.max(0, Math.min(100, 100 - deductions));
  const hasCritical = findings.some((f) => f.severity === "critical");
  let verdict: Verdict;
  if (hardStop || score < 50) verdict = "NO-GO";
  else if (score < 75 || hasCritical) verdict = "CAUTION";
  else verdict = "GO";
  return { score, verdict, findings };
}
