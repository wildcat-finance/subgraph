import { Address, BigInt, Bytes, DataSourceContext, ethereum } from "@graphprotocol/graph-ts";
import { afterEach, assert, clearStore, dataSourceMock, test } from "matchstick-as/assembly";
import {
  BankUpdated, BitExpiryUpdated, LenderRegistered, LenderRemoved,
  AdministratorTransferred as RegistryTransferred
} from "../generated/KYCRegistry/KYCRegistry";
import {
  BorrowerAllowanceUpdated, ClosedMarketSlotReclaimed, HooksAuthorized, HooksBorrowerMigrated,
  HooksFactoryUpdated, ProviderAttachmentEnabledUpdated, RoleProviderDeployed, UnusedSlotsReduced
} from "../generated/KYCRoleProviderFactory/KYCRoleProviderFactory";
import * as registry from "../src/kyc-registry";
import * as factory from "../src/kyc-policy-factory";
import { createV25Event } from "./v2-5-test-utils";

const REGISTRY = Address.fromString("0x0000000000000000000000000000000000000001");
const FACTORY = Address.fromString("0x0000000000000000000000000000000000000002");
const ADMIN = Address.fromString("0x0000000000000000000000000000000000000003");
const BORROWER = Address.fromString("0x0000000000000000000000000000000000000004");
const HOOKS = Address.fromString("0x0000000000000000000000000000000000000005");
const MARKET = Address.fromString("0x0000000000000000000000000000000000000006");
const POLICY = Address.fromString("0x0000000000000000000000000000000000000007");
const HOOKS_FACTORY = Address.fromString("0x0000000000000000000000000000000000000008");
const MARKET_2 = Address.fromString("0x0000000000000000000000000000000000000012");
const MARKET_3 = Address.fromString("0x0000000000000000000000000000000000000013");
const MARKET_4 = Address.fromString("0x0000000000000000000000000000000000000014");
const TX = "0x1122334455667788990011223344556677889900112233445566778899001122";

function addr(a: Address): ethereum.Value { return ethereum.Value.fromAddress(a); }
function uint(n: i32): ethereum.Value { return ethereum.Value.fromUnsignedBigInt(BigInt.fromI32(n)); }
function event(address: Address, index: i32, values: ethereum.Value[]): ethereum.Event {
  let result = createV25Event(address, index);
  for (let i = 0; i < values.length; i++) result.parameters.push(new ethereum.EventParam(i.toString(), values[i]));
  return result;
}
function useSource(address: Address): void {
  let context = new DataSourceContext();
  context.setString("initialAdministrator", ADMIN.toHexString());
  context.setString("registry", REGISTRY.toHexString());
  context.setString("deployTxHash", TX);
  dataSourceMock.setAddressAndContext(address.toHexString(), context);
}

afterEach(() => {
  clearStore();
  dataSourceMock.resetValues();
});

test("a cleared flag loses its expiry even when granted again in the same block", () => {
  useSource(REGISTRY);
  registry.handleDeployment(createV25Event(REGISTRY, 0).block);
  registry.handleLenderRegistered(changetype<LenderRegistered>(event(REGISTRY, 1, [addr(BORROWER)])));
  let high = BigInt.fromI32(1).leftShift(255);
  let flags = ethereum.Value.fromUnsignedBigInt(high.plus(BigInt.fromI32(1)));
  let id = REGISTRY.toHexString() + "-" + BORROWER.toHexString();
  let bank = id + "-12";
  registry.handleBankUpdated(changetype<BankUpdated>(event(REGISTRY, 2, [addr(ADMIN), addr(BORROWER), uint(12), uint(0), flags, uint(3)])));
  registry.handleBitExpiryUpdated(changetype<BitExpiryUpdated>(event(REGISTRY, 3, [addr(ADMIN), addr(BORROWER), uint(12), uint(255), uint(900)])));
  registry.handleBitExpiryUpdated(changetype<BitExpiryUpdated>(event(REGISTRY, 4, [addr(ADMIN), addr(BORROWER), uint(12), uint(0), uint(850)])));
  registry.handleBankUpdated(changetype<BankUpdated>(event(REGISTRY, 5, [addr(ADMIN), addr(BORROWER), uint(12), flags, uint(1), uint(3)])));
  registry.handleBankUpdated(changetype<BankUpdated>(event(REGISTRY, 6, [addr(ADMIN), addr(BORROWER), uint(12), uint(1), flags, uint(4)])));
  assert.fieldEquals("KYCFlagBank", bank, "expiringMask", "1");
  assert.fieldEquals("KYCFlagBank", bank, "lastSourceId", "4");
  assert.notInStore("KYCBitExpiry", bank + "-255");
  assert.fieldEquals("KYCBitExpiry", bank + "-0", "expiresAt", "850");
  registry.handleBankUpdated(changetype<BankUpdated>(event(REGISTRY, 7, [addr(ADMIN), addr(BORROWER), uint(12), flags, uint(0), uint(4)])));
  assert.fieldEquals("KYCAccount", id, "registered", "true");
  registry.handleLenderRemoved(changetype<LenderRemoved>(event(REGISTRY, 8, [addr(ADMIN), addr(BORROWER)])));
  assert.fieldEquals("KYCAccount", id, "registered", "false");
  registry.handleAdministratorTransferred(changetype<RegistryTransferred>(event(REGISTRY, 9, [addr(ADMIN), addr(BORROWER)])));
  registry.handleDeployment(createV25Event(REGISTRY, 10).block);
  assert.fieldEquals("KYCRegistry", REGISTRY.toHexString(), "administrator", BORROWER.toHexString());
});

test("constructor approvals and later immutable policies are discoverable from the factory", () => {
  useSource(FACTORY);
  factory.handleHooksFactoryUpdated(changetype<HooksFactoryUpdated>(event(FACTORY, 0,
    [addr(ADMIN), addr(HOOKS_FACTORY), ethereum.Value.fromBoolean(true)])));
  factory.handleDeployment(createV25Event(FACTORY, 1).block);
  let factoryId = FACTORY.toHexString();
  assert.fieldEquals("RoleProviderFactory", factoryId, "registry", REGISTRY.toHexString());
  assert.fieldEquals("KYCHooksFactoryApproval", factoryId + "-" + HOOKS_FACTORY.toHexString(), "allowed", "true");
  let bank = new ethereum.Tuple();
  bank.push(uint(2));
  bank.push(ethereum.Value.fromUnsignedBigInt(BigInt.fromI32(1).leftShift(200)));
  bank.push(uint(7));
  let hash = ethereum.Value.fromFixedBytes(Bytes.fromHexString(TX));
  factory.handleRoleProviderDeployed(changetype<RoleProviderDeployed>(event(FACTORY, 2,
    [addr(POLICY), hash, ethereum.Value.fromString("Demo policy"), ethereum.Value.fromTupleArray([bank])])));
  let provider = POLICY.toHexString();
  assert.fieldEquals("RoleProviderInstance", provider, "kind", "KYC_POLICY");
  assert.fieldEquals("RoleProviderInstance", provider, "deployer", ADMIN.toHexString());
  assert.fieldEquals("RoleProviderInstance", provider, "policyHash", TX);
  assert.fieldEquals("RoleProviderInstance", provider, "attachmentEnabled", "true");
  assert.fieldEquals("KYCBankPolicy", provider + "-2", "requiredMask", BigInt.fromI32(1).leftShift(200).toString());
  factory.handleProviderAttachmentEnabledUpdated(changetype<ProviderAttachmentEnabledUpdated>(event(FACTORY, 3,
    [addr(ADMIN), addr(POLICY), ethereum.Value.fromBoolean(false)])));
  assert.fieldEquals("RoleProviderInstance", provider, "attachmentEnabled", "false");
  assert.fieldEquals("KYCBankPolicy", provider + "-2", "forbiddenMask", "7");
});

test("replays inline and over-cap reclaims, migration and the last-slot issuance boundary", () => {
  useSource(FACTORY);
  factory.handleDeployment(createV25Event(FACTORY, 0).block);
  let hooks = FACTORY.toHexString() + "-" + HOOKS.toHexString();
  let owner = FACTORY.toHexString() + "-" + BORROWER.toHexString();
  let next = FACTORY.toHexString() + "-" + ADMIN.toHexString();
  factory.handleHooksAuthorized(changetype<HooksAuthorized>(event(FACTORY, 1,
    [addr(HOOKS_FACTORY), addr(HOOKS), addr(BORROWER), uint(0), uint(1)])));
  factory.handleClosedMarketSlotReclaimed(changetype<ClosedMarketSlotReclaimed>(event(FACTORY, 2,
    [addr(HOOKS), addr(MARKET), addr(BORROWER), uint(0)])));
  assert.fieldEquals("KYCBorrowerAllowance", owner, "usedSlots", "0");
  assert.fieldEquals("KYCHooksAuthorization", hooks, "authorized", "false");
  factory.handleBorrowerAllowanceUpdated(changetype<BorrowerAllowanceUpdated>(event(FACTORY, 3,
    [addr(ADMIN), addr(BORROWER), uint(0), uint(3)])));
  factory.handleHooksAuthorized(changetype<HooksAuthorized>(event(FACTORY, 4,
    [addr(HOOKS_FACTORY), addr(HOOKS), addr(BORROWER), uint(1), uint(4)])));
  factory.handleUnusedSlotsReduced(changetype<UnusedSlotsReduced>(event(FACTORY, 5,
    [addr(HOOKS), addr(BORROWER), uint(4), uint(3)])));
  // The fourth deployed market is over cap. Reclaiming index 1 emits these logs in order.
  factory.handleHooksAuthorized(changetype<HooksAuthorized>(event(FACTORY, 6,
    [addr(HOOKS_FACTORY), addr(HOOKS), addr(BORROWER), uint(3), uint(4)])));
  factory.handleClosedMarketSlotReclaimed(changetype<ClosedMarketSlotReclaimed>(event(FACTORY, 7,
    [addr(HOOKS), addr(MARKET_2), addr(BORROWER), uint(1)])));
  assert.fieldEquals("KYCBorrowerAllowance", owner, "usedSlots", "2");
  factory.handleBorrowerAllowanceUpdated(changetype<BorrowerAllowanceUpdated>(event(FACTORY, 8,
    [addr(ADMIN), addr(ADMIN), uint(0), uint(2)])));
  factory.handleHooksBorrowerMigrated(changetype<HooksBorrowerMigrated>(event(FACTORY, 9,
    [addr(ADMIN), addr(HOOKS), addr(BORROWER), addr(ADMIN), uint(2)])));
  assert.fieldEquals("KYCBorrowerAllowance", owner, "usedSlots", "0");
  assert.fieldEquals("KYCBorrowerAllowance", next, "usedSlots", "2");
  assert.fieldEquals("KYCHooksAuthorization", hooks, "borrower", next);
  factory.handleClosedMarketSlotReclaimed(changetype<ClosedMarketSlotReclaimed>(event(FACTORY, 10,
    [addr(HOOKS), addr(MARKET_3), addr(ADMIN), uint(2)])));
  assert.fieldEquals("KYCHooksAuthorization", hooks, "authorized", "true");
  factory.handleClosedMarketSlotReclaimed(changetype<ClosedMarketSlotReclaimed>(event(FACTORY, 11,
    [addr(HOOKS), addr(MARKET_4), addr(ADMIN), uint(3)])));
  assert.fieldEquals("KYCBorrowerAllowance", next, "usedSlots", "0");
  assert.fieldEquals("KYCHooksAuthorization", hooks, "authorized", "false");
  assert.entityCount("KYCClosedMarketReclaim", 4);
});
