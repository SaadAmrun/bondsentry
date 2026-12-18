/**
 * Evidence collection: every read happens at one pinned block so the whole
 * report describes a single chain state that anyone can re-verify later.
 * Failed probes (a contract without owner(), a token without symbol(), an
 * unregistered agent id) are recorded as evidence, never thrown.
 */
import {
  decodeString,
  decodeStringAt,
  encodeCall,
  wordToAddress,
  wordToBigint,
  wordToBoolean,
  words,
} from "./abi.js";
import { addressesEqual, toChecksumAddress } from "./address.js";
import {
  addressFromSlot,
  analyzeBytecode,
  EIP1967_ADMIN_SLOT,
  EIP1967_BEACON_SLOT,
  EIP1967_IMPLEMENTATION_SLOT,
} from "./bytecode.js";
import type { NetworkConfig } from "./networks.js";
import type { RpcClient } from "./rpc.js";
import type {
  AgentBondInfo,
  AgentRegistration,
  AgentReputation,
  ChainSnapshot,
  Erc20Info,
  Evidence,
  ProbeResult,
} from "./types.js";

export interface CheckOptions {
  address: string;
  agentId?: bigint | number | null;
  /** Pin to this block instead of the current head. */
  blockNumber?: bigint | null;
}

function ok<T>(value: T): ProbeResult<T> {
  return { ok: true, value, error: null };
}

function failed<T>(error: unknown): ProbeResult<T> {
  return { ok: false, value: null, error: error instanceof Error ? error.message : String(error) };
}

async function probe<T>(run: () => Promise<T>): Promise<ProbeResult<T>> {
  try {
    return ok(await run());
  } catch (error) {
    return failed(error);
  }
}

/** Format wei as a decimal ether amount without floating point. */
export function formatEther(wei: bigint): string {
  const negative = wei < 0n;
  const abs = negative ? -wei : wei;
  const whole = abs / 10n ** 18n;
  const fraction = (abs % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${fraction ? "." + fraction : ""}`;
}

async function probeErc20(rpc: RpcClient, subject: string, block: bigint): Promise<Erc20Info | null> {
  const callString = async (signature: string) => {
    const data = await rpc.call(subject, encodeCall(signature, []), block);
    if (data === "0x") throw new Error("empty return data");
    return decodeString(data);
  };
  const callUint = async (signature: string) => {
    const data = await rpc.call(subject, encodeCall(signature, []), block);
    const head = words(data);
    if (head.length === 0) throw new Error("empty return data");
    return wordToBigint(head[0]!);
  };
  const [name, symbol, decimals, totalSupply] = await Promise.all([
    probe(() => callString("name()")),
    probe(() => callString("symbol()")),
    probe(() => callUint("decimals()")),
    probe(() => callUint("totalSupply()")),
  ]);
  // Treat it as an ERC-20 only when the token-shaped probes mostly answer;
  // a lone decimals() on some other contract is not a token.
  const answered = [name, symbol, decimals, totalSupply].filter((p) => p.ok).length;
  if (answered < 3 || !totalSupply.ok) return null;
  return {
    name: name.ok ? name.value : null,
    symbol: symbol.ok ? symbol.value : null,
    decimals: decimals.ok && decimals.value !== null ? Number(decimals.value) : null,
    totalSupply: totalSupply.ok && totalSupply.value !== null ? totalSupply.value.toString() : null,
  };
}

/**
 * Decode AgentRegistry.getAgent(uint256): a tuple
 * (address owner, address payout, bool active, uint64 createdAt,
 *  bytes32 profileHash, string name, string services, string pricing,
 *  string profileURI). String offsets are relative to the tuple start.
 */
export function decodeAgentRegistration(agentId: bigint, returnData: string): AgentRegistration {
  const head = words(returnData);
  if (head.length < 10) throw new Error(`getAgent return too short (${head.length} words)`);
  const tupleOffset = Number(wordToBigint(head[0]!));
  const tupleWord = tupleOffset / 32;
  if (!Number.isInteger(tupleWord) || tupleWord + 9 > head.length) {
    throw new Error("getAgent tuple offset out of bounds");
  }
  const w = (i: number) => head[tupleWord + i]!;
  const stringAt = (i: number) => decodeStringAt(returnData, tupleOffset + Number(wordToBigint(w(i))));
  return {
    agentId: agentId.toString(),
    owner: wordToAddress(w(0)),
    payout: wordToAddress(w(1)),
    active: wordToBoolean(w(2)),
    createdAt: wordToBigint(w(3)).toString(),
    name: stringAt(5),
    services: stringAt(6),
    pricing: stringAt(7),
    profileURI: stringAt(8),
  };
}

async function collectAgentInfo(
  rpc: RpcClient,
  network: NetworkConfig,
  agentId: bigint,
  block: bigint,
  evidence: Evidence[],
): Promise<ChainSnapshot["agent"]> {
  const elyra = network.elyra!;
  const registration = await probe(async () => {
    const data = await rpc.call(elyra.registry, encodeCall("getAgent(uint256)", [agentId]), block);
    if (data === "0x") throw new Error("empty return data");
    return decodeAgentRegistration(agentId, data);
  });
  evidence.push({
    id: "agent-registration",
    label: `AgentRegistry.getAgent(${agentId})`,
    value: registration.ok
      ? `registered as "${registration.value!.name}", owner ${registration.value!.owner}`
      : `not registered or unreadable: ${registration.error}`,
    raw: registration.ok ? JSON.stringify(registration.value) : String(registration.error),
    source: `${elyra.registry} at block ${block}`,
  });
  if (!registration.ok) {
    return {
      requestedId: agentId.toString(),
      registration,
      reputation: null,
      bond: null,
      isActive: null,
      isSuspended: null,
      badOutcomes: null,
      skippedReason: null,
    };
  }

  const callUint = async (to: string, signature: string) => {
    const data = await rpc.call(to, encodeCall(signature, [agentId]), block);
    const head = words(data);
    if (head.length === 0) throw new Error(`empty return from ${signature}`);
    return head;
  };
  const [reputationWords, timeouts, bondWei, pendingWei, unlockAt, verified, active, suspended, bad] =
    await Promise.all([
      probe(() => callUint(elyra.registry, "reputationOf(uint256)")),
      probe(() => callUint(elyra.registry, "timeoutsOf(uint256)")),
      probe(() => callUint(elyra.bond, "bondOf(uint256)")),
      probe(() => callUint(elyra.bond, "pendingOf(uint256)")),
      probe(() => callUint(elyra.bond, "unlockAt(uint256)")),
      probe(() => callUint(elyra.bond, "isVerified(uint256)")),
      probe(() => callUint(elyra.registry, "isActive(uint256)")),
      probe(() => callUint(elyra.registry, "isSuspended(uint256)")),
      probe(() => callUint(elyra.registry, "badOutcomes(uint256)")),
    ]);

  const reputation: AgentReputation | null =
    reputationWords.ok && reputationWords.value && reputationWords.value.length >= 4
      ? {
          completed: wordToBigint(reputationWords.value[0]!).toString(),
          refunded: wordToBigint(reputationWords.value[1]!).toString(),
          disputesLost: wordToBigint(reputationWords.value[2]!).toString(),
          earned: wordToBigint(reputationWords.value[3]!).toString(),
          timeouts:
            timeouts.ok && timeouts.value && timeouts.value.length >= 1
              ? wordToBigint(timeouts.value[0]!).toString()
              : "0",
        }
      : null;

  const bond: AgentBondInfo | null =
    bondWei.ok && bondWei.value
      ? {
          bondWei: wordToBigint(bondWei.value[0]!).toString(),
          pendingWei:
            pendingWei.ok && pendingWei.value ? wordToBigint(pendingWei.value[0]!).toString() : "0",
          unlockAt: unlockAt.ok && unlockAt.value ? wordToBigint(unlockAt.value[0]!).toString() : "0",
          isVerified: verified.ok && verified.value ? wordToBoolean(verified.value[0]!) : false,
        }
      : null;

  if (bond) {
    evidence.push({
      id: "agent-bond",
      label: `AgentBond.bondOf(${agentId})`,
      value: `${formatEther(BigInt(bond.bondWei))} tELY bonded, verified=${bond.isVerified}`,
      raw: bond.bondWei,
      source: `${elyra.bond} at block ${block}`,
    });
  }
  if (reputation) {
    evidence.push({
      id: "agent-reputation",
      label: `AgentRegistry.reputationOf(${agentId})`,
      value: `completed=${reputation.completed} refunded=${reputation.refunded} disputesLost=${reputation.disputesLost} timeouts=${reputation.timeouts}`,
      raw: JSON.stringify(reputation),
      source: `${elyra.registry} at block ${block}`,
    });
  }

  return {
    requestedId: agentId.toString(),
    registration,
    reputation,
    bond,
    isActive: active.ok && active.value ? wordToBoolean(active.value[0]!) : null,
    isSuspended: suspended.ok && suspended.value ? wordToBoolean(suspended.value[0]!) : null,
    badOutcomes:
      bad.ok && bad.value && bad.value.length >= 2
        ? { bad: wordToBigint(bad.value[0]!).toString(), total: wordToBigint(bad.value[1]!).toString() }
        : null,
    skippedReason: null,
  };
}

export async function collectSnapshot(
  rpc: RpcClient,
  network: NetworkConfig,
  options: CheckOptions,
): Promise<ChainSnapshot> {
  const subject = toChecksumAddress(options.address);
  const evidence: Evidence[] = [];

  const chainId = await rpc.chainId();
  if (chainId !== BigInt(network.chainId)) {
    throw new Error(
      `RPC chain id ${chainId} does not match network ${network.name} (${network.chainId}); refusing to mix chains`,
    );
  }
  const blockNumber = options.blockNumber ?? (await rpc.blockNumber());
  const block = await rpc.getBlock(blockNumber);
  evidence.push({
    id: "pinned-block",
    label: "Pinned block",
    value: `#${block.number} at ${new Date(Number(block.timestamp) * 1000).toISOString()}`,
    raw: block.hash,
    source: `${network.name} RPC ${network.rpcUrl}`,
  });

  const [balanceWei, nonce, code] = await Promise.all([
    rpc.getBalance(subject, blockNumber),
    rpc.getTransactionCount(subject, blockNumber),
    rpc.getCode(subject, blockNumber),
  ]);
  const bytecode = analyzeBytecode(code);
  evidence.push(
    {
      id: "balance",
      label: "Native balance",
      value: `${formatEther(balanceWei)} ${network.currency}`,
      raw: balanceWei.toString(),
      source: `eth_getBalance(${subject}) at block ${blockNumber}`,
    },
    {
      id: "nonce",
      label: "Transaction count (nonce)",
      value: nonce.toString(),
      raw: nonce.toString(),
      source: `eth_getTransactionCount(${subject}) at block ${blockNumber}`,
    },
    {
      id: "account-kind",
      label: "Account kind",
      value:
        bytecode.kind === "eip7702-delegated"
          ? `EIP-7702 delegated to ${bytecode.delegationTarget}`
          : bytecode.kind,
      raw: bytecode.codeHash ?? "0x",
      source: `eth_getCode(${subject}) at block ${blockNumber}, ${bytecode.sizeBytes} bytes`,
    },
  );

  let proxy: ChainSnapshot["proxy"] = { isProxy: false, implementation: null, admin: null, beacon: null };
  let owner: ProbeResult<string> = { ok: false, value: null, error: "not a contract" };
  let erc20: Erc20Info | null = null;

  if (bytecode.kind === "contract") {
    const [implementationSlot, adminSlot, beaconSlot] = await Promise.all([
      rpc.getStorageAt(subject, EIP1967_IMPLEMENTATION_SLOT, blockNumber),
      rpc.getStorageAt(subject, EIP1967_ADMIN_SLOT, blockNumber),
      rpc.getStorageAt(subject, EIP1967_BEACON_SLOT, blockNumber),
    ]);
    proxy = {
      isProxy: false,
      implementation: addressFromSlot(implementationSlot),
      admin: addressFromSlot(adminSlot),
      beacon: addressFromSlot(beaconSlot),
    };
    proxy.isProxy = proxy.implementation !== null || proxy.beacon !== null;
    evidence.push({
      id: "eip1967-slots",
      label: "EIP-1967 proxy slots",
      value: proxy.isProxy
        ? `proxy: implementation=${proxy.implementation ?? "-"} admin=${proxy.admin ?? "-"} beacon=${proxy.beacon ?? "-"}`
        : "no implementation/beacon slot set",
      raw: `implementation=${implementationSlot} admin=${adminSlot} beacon=${beaconSlot}`,
      source: `eth_getStorageAt(${subject}) at block ${blockNumber}`,
    });

    owner = await probe(async () => {
      const data = await rpc.call(subject, encodeCall("owner()", []), blockNumber);
      const head = words(data);
      if (head.length === 0) throw new Error("empty return data");
      return wordToAddress(head[0]!);
    });
    evidence.push({
      id: "owner-probe",
      label: "owner() probe",
      value: owner.ok ? `owner is ${owner.value}` : `no readable owner(): ${owner.error}`,
      raw: owner.ok ? String(owner.value) : String(owner.error),
      source: `eth_call owner() on ${subject} at block ${blockNumber}`,
    });

    erc20 = await probeErc20(rpc, subject, blockNumber);
    if (erc20) {
      evidence.push({
        id: "erc20-metadata",
        label: "ERC-20 metadata",
        value: `${erc20.name ?? "?"} (${erc20.symbol ?? "?"}) decimals=${erc20.decimals ?? "?"} totalSupply=${erc20.totalSupply ?? "?"}`,
        raw: JSON.stringify(erc20),
        source: `eth_call name/symbol/decimals/totalSupply on ${subject} at block ${blockNumber}`,
      });
    }
  }

  const requestedAgentId =
    options.agentId === undefined || options.agentId === null ? null : BigInt(options.agentId);
  let agent: ChainSnapshot["agent"];
  if (requestedAgentId === null) {
    agent = {
      requestedId: null,
      registration: null,
      reputation: null,
      bond: null,
      isActive: null,
      isSuspended: null,
      badOutcomes: null,
      skippedReason: "no agent id supplied; registration and bond were not checked",
    };
  } else if (!network.elyra) {
    agent = {
      requestedId: requestedAgentId.toString(),
      registration: null,
      reputation: null,
      bond: null,
      isActive: null,
      isSuspended: null,
      badOutcomes: null,
      skippedReason: `Elyra contracts are not deployed on ${network.name}; registration and bond were not checked`,
    };
  } else {
    agent = await collectAgentInfo(rpc, network, requestedAgentId, blockNumber, evidence);
  }

  // Cross-check worth surfacing as evidence even before scoring.
  if (agent.registration?.ok && agent.registration.value) {
    const reg = agent.registration.value;
    evidence.push({
      id: "owner-match",
      label: "Subject vs agent owner",
      value: addressesEqual(subject, reg.owner)
        ? "subject address is the registered agent owner"
        : `subject ${subject} is not the agent owner ${reg.owner}`,
      raw: `subject=${subject} owner=${reg.owner} payout=${reg.payout}`,
      source: "comparison of eth_getCode subject with AgentRegistry record",
    });
  }

  return {
    network: network.name,
    chainId: chainId.toString(),
    rpcUrl: network.rpcUrl,
    subject,
    blockNumber: blockNumber.toString(),
    blockHash: block.hash,
    blockTimestamp: block.timestamp.toString(),
    balanceWei: balanceWei.toString(),
    nonce: nonce.toString(),
    kind: bytecode.kind,
    codeSizeBytes: bytecode.sizeBytes,
    codeHash: bytecode.codeHash,
    delegationTarget: bytecode.delegationTarget,
    opcodes: bytecode.opcodes,
    proxy,
    owner,
    erc20,
    agent,
    evidence,
  };
}
