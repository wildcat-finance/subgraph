import { Address, BigInt, Bytes, dataSource, ethereum, store } from "@graphprotocol/graph-ts";
import {
  AdministratorTransferCancelled,
  AdministratorTransferRequested,
  AdministratorTransferred,
  BankUpdated,
  BitExpiryUpdated,
  KeeperUpdated,
  LenderRegistered,
  LenderRemoved,
} from "../generated/KYCRegistry/KYCRegistry";
import {
  KYCAccount,
  KYCBitExpiry,
  KYCFlagBank,
  KYCKeeper,
  KYCRegistry,
  KYCRegistryEvent,
} from "../generated/schema";
import { generateEventId } from "./utils";

function registryAt(address: Address, block: ethereum.Block): KYCRegistry {
  let id = address.toHexString();
  let registry = KYCRegistry.load(id);
  if (registry == null) {
    let context = dataSource.context();
    registry = new KYCRegistry(id);
    registry.administrator = Address.fromString(context.getString("initialAdministrator"));
    registry.deploymentTarget = context.getString("deploymentTarget") == "true";
    registry.deployedAtBlock = block.number;
    registry.deployedAtTransaction = Bytes.fromHexString(context.getString("deployTxHash"));
    registry.save();
  }
  return registry;
}

// The first Sepolia registry emitted no constructor logs.
export function handleDeployment(block: ethereum.Block): void {
  registryAt(dataSource.address(), block);
}

function history(event: ethereum.Event, kind: string): KYCRegistryEvent {
  let record = new KYCRegistryEvent(generateEventId(event));
  record.registry = event.address.toHexString();
  record.kind = kind;
  record.blockNumber = event.block.number;
  record.blockTimestamp = event.block.timestamp;
  record.transactionHash = event.transaction.hash;
  record.logIndex = event.logIndex;
  return record;
}

export function handleAdministratorTransferRequested(event: AdministratorTransferRequested): void {
  let registry = registryAt(event.address, event.block);
  registry.pendingAdministrator = event.params.pendingAdministrator;
  registry.save();

  let record = history(event, "AdministratorTransferRequested");
  record.administrator = event.params.administrator;
  record.previousPendingAdministrator = event.params.previousPendingAdministrator;
  record.pendingAdministrator = event.params.pendingAdministrator;
  record.save();
}

export function handleAdministratorTransferCancelled(event: AdministratorTransferCancelled): void {
  let registry = registryAt(event.address, event.block);
  registry.pendingAdministrator = null;
  registry.save();

  let record = history(event, "AdministratorTransferCancelled");
  record.administrator = event.params.administrator;
  record.previousPendingAdministrator = event.params.cancelledPendingAdministrator;
  record.save();
}

export function handleAdministratorTransferred(event: AdministratorTransferred): void {
  let registry = registryAt(event.address, event.block);
  registry.administrator = event.params.newAdministrator;
  registry.pendingAdministrator = null;
  registry.save();

  let record = history(event, "AdministratorTransferred");
  record.administrator = event.params.previousAdministrator;
  record.newAdministrator = event.params.newAdministrator;
  record.save();
}

export function handleKeeperUpdated(event: KeeperUpdated): void {
  let registry = registryAt(event.address, event.block);
  let keeper = new KYCKeeper(registry.id + "-" + event.params.keeper.toHexString());
  keeper.registry = registry.id;
  keeper.account = event.params.keeper;
  keeper.allowed = event.params.allowed;
  keeper.save();

  let record = history(event, "KeeperUpdated");
  record.administrator = event.params.administrator;
  record.keeper = keeper.account;
  record.allowed = keeper.allowed;
  record.save();
}

function getAccount(event: ethereum.Event, address: Address): KYCAccount {
  let registry = registryAt(event.address, event.block);
  let id = registry.id + "-" + address.toHexString();
  let account = KYCAccount.load(id);
  if (account == null) {
    account = new KYCAccount(id);
    account.registry = registry.id;
    account.account = address;
    // A zero-value write can occur without a registration.
    account.registered = false;
    account.save();
  }
  return account;
}

function markChanged(account: KYCAccount, block: ethereum.Block): void {
  account.lastChangedBlock = block.number;
  account.lastChangedTimestamp = block.timestamp;
  account.save();
}

export function handleLenderRegistered(event: LenderRegistered): void {
  let account = getAccount(event, event.params.account);
  account.registered = true;
  markChanged(account, event.block);

  let record = history(event, "LenderRegistered");
  record.account = account.id;
  record.save();
}

export function handleLenderRemoved(event: LenderRemoved): void {
  let account = getAccount(event, event.params.account);
  account.registered = false;
  markChanged(account, event.block);

  let record = history(event, "LenderRemoved");
  record.account = account.id;
  record.caller = event.params.caller;
  record.save();
}

function getBank(account: KYCAccount, index: i32): KYCFlagBank {
  let id = account.id + "-" + index.toString();
  let bank = KYCFlagBank.load(id);
  if (bank == null) {
    bank = new KYCFlagBank(id);
    bank.account = account.id;
    bank.bank = index;
    bank.flags = BigInt.zero();
    bank.expiringMask = BigInt.zero();
  }
  return bank;
}

function markBankChanged(account: KYCAccount, bank: KYCFlagBank, block: ethereum.Block): void {
  bank.lastChangedBlock = block.number;
  bank.lastChangedTimestamp = block.timestamp;
  markChanged(account, block);
}

export function handleBankUpdated(event: BankUpdated): void {
  let account = getAccount(event, event.params.account);
  let bank = getBank(account, event.params.bank);
  let flags = event.params.newFlags;
  if (!flags.equals(event.params.previousFlags)) {
    // A cleared flag loses its expiry without a BitExpiryUpdated event.
    let remaining = bank.expiringMask.bitAnd(flags);
    let cleared = bank.expiringMask.minus(remaining);
    let one = BigInt.fromI32(1);
    for (let bit = 0; !cleared.isZero(); bit++) {
      if (!cleared.bitAnd(one).isZero()) {
        store.remove("KYCBitExpiry", bank.id + "-" + bit.toString());
      }
      cleared = cleared.rightShift(1);
    }
    bank.expiringMask = remaining;
    markBankChanged(account, bank, event.block);
  }
  bank.flags = flags;
  bank.lastKeeper = event.params.keeper;
  bank.lastSourceId = event.params.sourceId;
  bank.lastWrittenBlock = event.block.number;
  bank.lastWrittenTimestamp = event.block.timestamp;
  bank.save();

  let record = history(event, "BankUpdated");
  record.account = account.id;
  record.flagBank = bank.id;
  record.keeper = event.params.keeper;
  record.sourceId = event.params.sourceId;
  record.previousFlags = event.params.previousFlags;
  record.newFlags = flags;
  record.save();
}

export function handleBitExpiryUpdated(event: BitExpiryUpdated): void {
  let account = getAccount(event, event.params.account);
  let bank = getBank(account, event.params.bank);
  let bit = event.params.bit;
  let mask = BigInt.fromI32(1).leftShift(<u8>bit);
  let id = bank.id + "-" + bit.toString();
  let prior = KYCBitExpiry.load(id);
  let previous = prior == null ? BigInt.zero() : prior.expiresAt;
  let next = event.params.expiresAt;
  if (!previous.equals(next)) {
    if (next.isZero()) {
      bank.expiringMask = bank.expiringMask.minus(bank.expiringMask.bitAnd(mask));
      store.remove("KYCBitExpiry", id);
    } else {
      let expiry = new KYCBitExpiry(id);
      expiry.flagBank = bank.id;
      expiry.bit = bit;
      expiry.expiresAt = next;
      expiry.save();
      bank.expiringMask = bank.expiringMask.bitOr(mask);
    }
    markBankChanged(account, bank, event.block);
  }
  bank.save();

  let record = history(event, "BitExpiryUpdated");
  record.account = account.id;
  record.flagBank = bank.id;
  record.keeper = event.params.keeper;
  record.bit = bit;
  record.expiresAt = next;
  record.save();
}
