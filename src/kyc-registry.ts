import { Address, BigInt, Bytes, dataSource, ethereum, store } from "@graphprotocol/graph-ts";
import {
  AdministratorTransferCancelled, AdministratorTransferRequested, AdministratorTransferred,
  BankUpdated, BitExpiryUpdated, KeeperUpdated, LenderRegistered, LenderRemoved
} from "../generated/KYCRegistry/KYCRegistry";
import { KYCAccount, KYCBitExpiry, KYCFlagBank, KYCKeeper, KYCRegistry } from "../generated/schema";

function registryAt(address: Address, block: ethereum.Block): KYCRegistry {
  let id = address.toHexString();
  let registry = KYCRegistry.load(id);
  if (registry == null) {
    let context = dataSource.context();
    registry = new KYCRegistry(id);
    registry.administrator = Address.fromString(context.getString("initialAdministrator"));
    registry.deployedAtBlock = block.number;
    registry.deployedAtTransaction = Bytes.fromHexString(context.getString("deployTxHash"));
    registry.save();
  }
  return registry;
}

export function handleDeployment(block: ethereum.Block): void {
  registryAt(dataSource.address(), block);
}

export function handleAdministratorTransferRequested(event: AdministratorTransferRequested): void {
  let registry = registryAt(event.address, event.block);
  registry.pendingAdministrator = event.params.pendingAdministrator;
  registry.save();
}

export function handleAdministratorTransferCancelled(event: AdministratorTransferCancelled): void {
  let registry = registryAt(event.address, event.block);
  registry.pendingAdministrator = null;
  registry.save();
}

export function handleAdministratorTransferred(event: AdministratorTransferred): void {
  let registry = registryAt(event.address, event.block);
  registry.administrator = event.params.newAdministrator;
  registry.pendingAdministrator = null;
  registry.save();
}

export function handleKeeperUpdated(event: KeeperUpdated): void {
  let registry = registryAt(event.address, event.block);
  let keeper = new KYCKeeper(registry.id + "-" + event.params.keeper.toHexString());
  keeper.registry = registry.id;
  keeper.account = event.params.keeper;
  keeper.allowed = event.params.allowed;
  keeper.save();
}

function getAccount(event: ethereum.Event, address: Address): KYCAccount {
  let registry = registryAt(event.address, event.block);
  let id = registry.id + "-" + address.toHexString();
  let account = KYCAccount.load(id);
  if (account == null) {
    account = new KYCAccount(id);
    account.registry = registry.id;
    account.account = address;
    account.registered = false;
    account.save();
  }
  return account;
}

export function handleLenderRegistered(event: LenderRegistered): void {
  let account = getAccount(event, event.params.account);
  account.registered = true;
  account.save();
}

export function handleLenderRemoved(event: LenderRemoved): void {
  let account = getAccount(event, event.params.account);
  account.registered = false;
  account.save();
}

function getBank(event: ethereum.Event, address: Address, index: i32): KYCFlagBank {
  let account = getAccount(event, address);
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

export function handleBankUpdated(event: BankUpdated): void {
  let bank = getBank(event, event.params.account, event.params.bank);
  let remaining = bank.expiringMask.bitAnd(event.params.newFlags);

  // clearing a flag cancels its expiry without a separate BitExpiryUpdated log.
  let cleared = bank.expiringMask.minus(remaining);
  let one = BigInt.fromI32(1);
  for (let bit = 0; !cleared.isZero(); bit++) {
    if (!cleared.bitAnd(one).isZero()) store.remove("KYCBitExpiry", bank.id + "-" + bit.toString());
    cleared = cleared.rightShift(1);
  }
  bank.flags = event.params.newFlags;
  bank.expiringMask = remaining;
  bank.lastKeeper = event.params.keeper;
  bank.lastSourceId = event.params.sourceId;
  bank.save();
}

export function handleBitExpiryUpdated(event: BitExpiryUpdated): void {
  let bank = getBank(event, event.params.account, event.params.bank);
  let bit = event.params.bit;
  let mask = BigInt.fromI32(1).leftShift(<u8>bit);
  let id = bank.id + "-" + bit.toString();
  if (event.params.expiresAt.isZero()) {
    bank.expiringMask = bank.expiringMask.minus(bank.expiringMask.bitAnd(mask));
    store.remove("KYCBitExpiry", id);
  } else {
    let expiry = new KYCBitExpiry(id);
    expiry.flagBank = bank.id;
    expiry.bit = bit;
    expiry.expiresAt = event.params.expiresAt;
    expiry.save();
    bank.expiringMask = bank.expiringMask.bitOr(mask);
  }
  bank.save();
}
