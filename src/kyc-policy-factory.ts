import { Address, BigInt, Bytes, dataSource, ethereum, store } from "@graphprotocol/graph-ts";
import {
  AdministratorTransferCancelled, AdministratorTransferRequested, AdministratorTransferred,
  BorrowerAllowanceUpdated, ClosedMarketSlotReclaimed, HooksAuthorized, HooksBorrowerMigrated,
  HooksFactoryUpdated, ProviderAttachmentEnabledUpdated, RoleProviderDeployed,
  SlotReclamationEnabledUpdated, UnusedSlotsReduced
} from "../generated/KYCRoleProviderFactory/KYCRoleProviderFactory";
import {
  KYCBankPolicy, KYCBorrowerAllowance, KYCClosedMarketReclaim, KYCHooksAuthorization,
  KYCHooksFactoryApproval, RoleProviderFactory, RoleProviderInstance
} from "../generated/schema";
import { getOrCreateRoleProviderFactory, recordRoleProviderDeployment } from "./role-provider-factory-domain";

function factoryAt(address: Address): RoleProviderFactory {
  let factory = getOrCreateRoleProviderFactory(address, "KYC_POLICY");
  if (factory.registry == null) {
    let context = dataSource.context();
    factory.registry = Address.fromString(context.getString("registry")).toHexString();
    factory.administrator = Address.fromString(context.getString("initialAdministrator"));
    factory.slotReclamationEnabled = true;
    factory.save();
  }
  return factory;
}

export function handleDeployment(block: ethereum.Block): void {
  factoryAt(dataSource.address());
}

export function handleAdministratorTransferRequested(event: AdministratorTransferRequested): void {
  let factory = factoryAt(event.address);
  factory.pendingAdministrator = event.params.pendingAdministrator;
  factory.save();
}

export function handleAdministratorTransferCancelled(event: AdministratorTransferCancelled): void {
  let factory = factoryAt(event.address);
  factory.pendingAdministrator = null;
  factory.save();
}

export function handleAdministratorTransferred(event: AdministratorTransferred): void {
  let factory = factoryAt(event.address);
  factory.administrator = event.params.newAdministrator;
  factory.pendingAdministrator = null;
  factory.save();
}

export function handleHooksFactoryUpdated(event: HooksFactoryUpdated): void {
  let factory = factoryAt(event.address);
  let hooksFactory = event.params.hooksFactory;
  let approval = new KYCHooksFactoryApproval(factory.id + "-" + hooksFactory.toHexString());
  approval.factory = factory.id;
  approval.hooksFactory = hooksFactory;
  approval.allowed = event.params.allowed;
  approval.save();
}

export function handleSlotReclamationEnabledUpdated(event: SlotReclamationEnabledUpdated): void {
  let factory = factoryAt(event.address);
  factory.slotReclamationEnabled = event.params.enabled;
  factory.save();
}

export function handleRoleProviderDeployed(event: RoleProviderDeployed): void {
  let factory = factoryAt(event.address);

  // only the factory administrator can deploy a policy. its hash is the CREATE2 salt.
  let provider = recordRoleProviderDeployment(event, "KYC_POLICY", event.params.provider,
    Address.fromBytes(factory.administrator as Bytes), event.params.policyHash);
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
}

export function handleProviderAttachmentEnabledUpdated(event: ProviderAttachmentEnabledUpdated): void {
  let provider = RoleProviderInstance.load(event.params.provider.toHexString())!;
  provider.attachmentEnabled = event.params.enabled;
  provider.save();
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
  borrower.usedSlots = borrower.usedSlots.plus(auth.approvedMarketCount.minus(event.params.previousApprovedMarketCount));
  borrower.save();
}

export function handleUnusedSlotsReduced(event: UnusedSlotsReduced): void {
  let borrower = borrowerAllowance(event.address, event.params.borrower);
  let count = event.params.newApprovedMarketCount;
  borrower.usedSlots = borrower.usedSlots.minus(event.params.previousApprovedMarketCount.minus(count));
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
}

export function handleHooksBorrowerMigrated(event: HooksBorrowerMigrated): void {
  let previous = borrowerAllowance(event.address, event.params.previousBorrower);
  let current = borrowerAllowance(event.address, event.params.newBorrower);
  previous.usedSlots = previous.usedSlots.minus(event.params.activeSlotsMoved);
  current.usedSlots = current.usedSlots.plus(event.params.activeSlotsMoved);
  previous.save();
  current.save();
  let auth = KYCHooksAuthorization.load(authorizationId(event.address, event.params.hooksInstance))!;
  auth.borrower = current.id;
  auth.save();
}

export function handleClosedMarketSlotReclaimed(event: ClosedMarketSlotReclaimed): void {
  let auth = KYCHooksAuthorization.load(authorizationId(event.address, event.params.hooksInstance))!;
  let borrower = borrowerAllowance(event.address, event.params.borrower);

  // an over-cap reclaim emits HooksAuthorized first. the two logs leave usedSlots unchanged.
  let one = BigInt.fromI32(1);
  auth.reclaimedMarketCount = auth.reclaimedMarketCount.plus(one);
  auth.authorized = auth.approvedMarketCount.gt(auth.reclaimedMarketCount);
  borrower.usedSlots = borrower.usedSlots.minus(one);
  auth.save();
  borrower.save();
  let claim = new KYCClosedMarketReclaim(event.address.toHexString() + "-" + event.params.market.toHexString());
  claim.factory = event.address.toHexString();
  claim.hooksInstance = event.params.hooksInstance;
  claim.market = event.params.market;
  claim.borrower = event.params.borrower;
  claim.marketIndex = event.params.marketIndex;
  claim.transactionHash = event.transaction.hash;
  claim.blockNumber = event.block.number;
  claim.logIndex = event.logIndex;
  claim.save();
}
