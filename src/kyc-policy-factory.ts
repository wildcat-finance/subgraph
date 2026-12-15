import { Address, BigInt, Bytes, dataSource, ethereum, store } from "@graphprotocol/graph-ts";
import {
  AdministratorTransferCancelled,
  AdministratorTransferRequested,
  AdministratorTransferred,
  BorrowerAllowanceUpdated,
  ClosedMarketSlotReclaimed,
  HooksAuthorized,
  HooksBorrowerMigrated,
  HooksFactoryUpdated,
  ProviderAttachmentEnabledUpdated,
  RoleProviderDeployed,
  SlotReclamationEnabledUpdated,
  UnusedSlotsReduced,
} from "../generated/KYCRoleProviderFactory/KYCRoleProviderFactory";
import {
  KYCBankPolicy,
  KYCBorrowerAllowance,
  KYCClosedMarketReclaim,
  KYCHooksAuthorization,
  KYCHooksFactoryApproval,
  RoleProviderFactory,
  RoleProviderInstance,
  KYCFactoryEvent,
} from "../generated/schema";
import { getOrCreateRoleProviderInstance } from "./role-provider-domain";
import { generateEventId } from "./utils";

function factoryAt(address: Address, block: ethereum.Block): RoleProviderFactory {
  let id = address.toHexString();
  let factory = RoleProviderFactory.load(id);
  if (factory == null) {
    let context = dataSource.context();
    factory = new RoleProviderFactory(id);
    factory.address = address;
    factory.kind = "KYC_POLICY";
    factory.registry = Address.fromString(context.getString("registry")).toHexString();
    factory.administrator = Address.fromString(context.getString("initialAdministrator"));
    factory.deploymentTarget = context.getString("deploymentTarget") == "true";
    factory.deployedAtBlock = block.number;
    factory.deployedAtTransaction = Bytes.fromHexString(context.getString("deployTxHash"));
    factory.slotReclamationEnabled = true;
    factory.save();
  }
  return factory;
}

export function handleDeployment(block: ethereum.Block): void {
  factoryAt(dataSource.address(), block);
}

function history(event: ethereum.Event, kind: string): KYCFactoryEvent {
  let record = new KYCFactoryEvent(generateEventId(event));
  record.factory = event.address.toHexString();
  record.kind = kind;
  record.blockNumber = event.block.number;
  record.blockTimestamp = event.block.timestamp;
  record.transactionHash = event.transaction.hash;
  record.logIndex = event.logIndex;
  return record;
}

export function handleAdministratorTransferRequested(event: AdministratorTransferRequested): void {
  let factory = factoryAt(event.address, event.block);
  factory.pendingAdministrator = event.params.pendingAdministrator;
  factory.save();

  let record = history(event, "AdministratorTransferRequested");
  record.administrator = event.params.administrator;
  record.previousPendingAdministrator = event.params.previousPendingAdministrator;
  record.pendingAdministrator = event.params.pendingAdministrator;
  record.save();
}

export function handleAdministratorTransferCancelled(event: AdministratorTransferCancelled): void {
  let factory = factoryAt(event.address, event.block);
  factory.pendingAdministrator = null;
  factory.save();

  let record = history(event, "AdministratorTransferCancelled");
  record.administrator = event.params.administrator;
  record.previousPendingAdministrator = event.params.cancelledPendingAdministrator;
  record.save();
}

export function handleAdministratorTransferred(event: AdministratorTransferred): void {
  let factory = factoryAt(event.address, event.block);
  factory.administrator = event.params.newAdministrator;
  factory.pendingAdministrator = null;
  factory.save();

  let record = history(event, "AdministratorTransferred");
  record.administrator = event.params.previousAdministrator;
  record.newAdministrator = event.params.newAdministrator;
  record.save();
}

export function handleHooksFactoryUpdated(event: HooksFactoryUpdated): void {
  let factory = factoryAt(event.address, event.block);
  let hooksFactory = event.params.hooksFactory;
  let approval = new KYCHooksFactoryApproval(factory.id + "-" + hooksFactory.toHexString());
  approval.factory = factory.id;
  approval.hooksFactory = hooksFactory;
  approval.allowed = event.params.allowed;
  approval.save();

  let record = history(event, "HooksFactoryUpdated");
  record.administrator = event.params.administrator;
  record.hooksFactory = event.params.hooksFactory;
  record.enabled = event.params.allowed;
  record.save();
}

export function handleSlotReclamationEnabledUpdated(event: SlotReclamationEnabledUpdated): void {
  let factory = factoryAt(event.address, event.block);
  factory.slotReclamationEnabled = event.params.enabled;
  factory.save();

  let record = history(event, "SlotReclamationEnabledUpdated");
  record.administrator = event.params.administrator;
  record.enabled = event.params.enabled;
  record.save();
}

export function handleRoleProviderDeployed(event: RoleProviderDeployed): void {
  let factory = factoryAt(event.address, event.block);

  // Only the administrator can deploy. The tx sender can be a multisig signer.
  let provider = getOrCreateRoleProviderInstance(event.params.provider);
  provider.kind = "KYC_POLICY";
  provider.deploymentFactory = factory.id;
  provider.deployer = factory.administrator;
  provider.deployedAtBlock = event.block.number;
  provider.deployedAtTimestamp = event.block.timestamp;
  provider.deployedAtTransaction = event.transaction.hash;
  provider.deployedAtLogIndex = event.logIndex;
  provider.policyName = event.params.name;
  provider.policyHash = event.params.policyHash;
  provider.attachmentEnabled = true;
  provider.save();
  let policies = event.params.policies;
  for (let i = 0; i < policies.length; i++) {
    let input = policies[i];
    let bank = new KYCBankPolicy(provider.id + "-" + input.bank.toString());
    bank.provider = provider.id;
    bank.bank = input.bank;
    bank.requiredMask = input.requiredMask;
    bank.forbiddenMask = input.forbiddenMask;
    bank.save();
  }

  let record = history(event, "RoleProviderDeployed");
  record.provider = provider.id;
  record.administrator = factory.administrator;
  record.save();
}

export function handleProviderAttachmentEnabledUpdated(
  event: ProviderAttachmentEnabledUpdated
): void {
  let provider = RoleProviderInstance.load(event.params.provider.toHexString())!;
  provider.attachmentEnabled = event.params.enabled;
  provider.save();

  let record = history(event, "ProviderAttachmentEnabledUpdated");
  record.administrator = event.params.administrator;
  record.provider = provider.id;
  record.enabled = event.params.enabled;
  record.save();
}

function borrowerAllowance(factory: Address, address: Address): KYCBorrowerAllowance {
  let id = factory.toHexString() + "-" + address.toHexString();
  let borrower = KYCBorrowerAllowance.load(id);
  if (borrower == null) {
    borrower = new KYCBorrowerAllowance(id);
    borrower.factory = factory.toHexString();
    borrower.borrower = address;
    borrower.allowance = BigInt.zero();
    borrower.usedSlots = BigInt.zero();
  }
  return borrower;
}

function authorizationId(factory: Address, hooks: Address): string {
  return factory.toHexString() + "-" + hooks.toHexString();
}

export function handleBorrowerAllowanceUpdated(event: BorrowerAllowanceUpdated): void {
  let borrower = borrowerAllowance(event.address, event.params.borrower);
  borrower.allowance = event.params.newAllowance;
  borrower.save();

  let record = history(event, "BorrowerAllowanceUpdated");
  record.administrator = event.params.administrator;
  record.borrower = event.params.borrower;
  record.previousAllowance = event.params.previousAllowance;
  record.newAllowance = event.params.newAllowance;
  record.save();
}

export function handleHooksAuthorized(event: HooksAuthorized): void {
  let borrower = borrowerAllowance(event.address, event.params.borrower);
  let id = authorizationId(event.address, event.params.hooksInstance);
  let auth = KYCHooksAuthorization.load(id);
  if (auth == null) {
    auth = new KYCHooksAuthorization(id);
    auth.factory = event.address.toHexString();
    auth.hooksInstance = event.params.hooksInstance;
    auth.hooksFactory = event.params.hooksFactory;
    auth.borrower = borrower.id;
    auth.reclaimedMarketCount = BigInt.zero();
  }
  auth.approvedMarketCount = event.params.newApprovedMarketCount;
  auth.authorized = auth.approvedMarketCount.gt(auth.reclaimedMarketCount);
  auth.save();
  borrower.usedSlots = borrower.usedSlots.plus(
    auth.approvedMarketCount.minus(event.params.previousApprovedMarketCount)
  );
  borrower.save();

  let record = history(event, "HooksAuthorized");
  record.hooksFactory = event.params.hooksFactory;
  record.hooksInstance = event.params.hooksInstance;
  record.borrower = event.params.borrower;
  record.previousApprovedMarketCount = event.params.previousApprovedMarketCount;
  record.newApprovedMarketCount = event.params.newApprovedMarketCount;
  record.save();
}

export function handleUnusedSlotsReduced(event: UnusedSlotsReduced): void {
  let borrower = borrowerAllowance(event.address, event.params.borrower);
  let count = event.params.newApprovedMarketCount;
  borrower.usedSlots = borrower.usedSlots.minus(
    event.params.previousApprovedMarketCount.minus(count)
  );
  borrower.save();
  let id = authorizationId(event.address, event.params.hooksInstance);
  if (count.isZero()) {
    store.remove("KYCHooksAuthorization", id);
  } else {
    let auth = KYCHooksAuthorization.load(id)!;
    auth.approvedMarketCount = count;
    auth.authorized = count.gt(auth.reclaimedMarketCount);
    auth.save();
  }

  let record = history(event, "UnusedSlotsReduced");
  record.hooksInstance = event.params.hooksInstance;
  record.borrower = event.params.borrower;
  record.previousApprovedMarketCount = event.params.previousApprovedMarketCount;
  record.newApprovedMarketCount = event.params.newApprovedMarketCount;
  record.save();
}

export function handleHooksBorrowerMigrated(event: HooksBorrowerMigrated): void {
  let previous = borrowerAllowance(event.address, event.params.previousBorrower);
  let current = borrowerAllowance(event.address, event.params.newBorrower);
  previous.usedSlots = previous.usedSlots.minus(event.params.activeSlotsMoved);
  current.usedSlots = current.usedSlots.plus(event.params.activeSlotsMoved);
  previous.save();
  current.save();
  let auth = KYCHooksAuthorization.load(
    authorizationId(event.address, event.params.hooksInstance)
  )!;
  auth.borrower = current.id;
  auth.save();

  let record = history(event, "HooksBorrowerMigrated");
  record.caller = event.params.caller;
  record.hooksInstance = event.params.hooksInstance;
  record.previousBorrower = event.params.previousBorrower;
  record.borrower = event.params.newBorrower;
  record.activeSlotsMoved = event.params.activeSlotsMoved;
  record.save();
}

export function handleClosedMarketSlotReclaimed(event: ClosedMarketSlotReclaimed): void {
  let auth = KYCHooksAuthorization.load(
    authorizationId(event.address, event.params.hooksInstance)
  )!;
  let borrower = borrowerAllowance(event.address, event.params.borrower);

  // An over-cap reclaim emits HooksAuthorized first. The two logs leave usedSlots unchanged.
  let one = BigInt.fromI32(1);
  auth.reclaimedMarketCount = auth.reclaimedMarketCount.plus(one);
  auth.authorized = auth.approvedMarketCount.gt(auth.reclaimedMarketCount);
  borrower.usedSlots = borrower.usedSlots.minus(one);
  auth.save();
  borrower.save();
  let claim = new KYCClosedMarketReclaim(
    event.address.toHexString() + "-" + event.params.market.toHexString()
  );
  claim.factory = event.address.toHexString();
  claim.hooksInstance = event.params.hooksInstance;
  claim.market = event.params.market;
  claim.borrower = event.params.borrower;
  claim.marketIndex = event.params.marketIndex;
  claim.transactionHash = event.transaction.hash;
  claim.blockNumber = event.block.number;
  claim.logIndex = event.logIndex;
  claim.save();

  let record = history(event, "ClosedMarketSlotReclaimed");
  record.hooksInstance = event.params.hooksInstance;
  record.borrower = event.params.borrower;
  record.reclaim = claim.id;
  record.save();
}
