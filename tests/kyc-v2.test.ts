import { Address, BigInt, Bytes, DataSourceContext, ethereum } from "@graphprotocol/graph-ts";
import {
  afterEach,
  assert,
  clearStore,
  dataSourceMock,
  newMockEvent,
  test,
} from "matchstick-as/assembly";
import {
  BankUpdated,
  BitExpiryUpdated,
  LenderRegistered,
  LenderRemoved,
  KeeperUpdated,
  AdministratorTransferred as RegistryTransferred,
  AdministratorTransferRequested as RegistryRequested,
  AdministratorTransferCancelled as RegistryCancelled,
} from "../generated/KYCRegistry/KYCRegistry";
import {
  AdministratorTransferRequested,
  AdministratorTransferCancelled,
  AdministratorTransferred,
  SlotReclamationEnabledUpdated,
  BorrowerAllowanceUpdated,
  ClosedMarketSlotReclaimed,
  HooksAuthorized,
  HooksBorrowerMigrated,
  HooksFactoryUpdated,
  ProviderAttachmentEnabledUpdated,
  RoleProviderDeployed,
  UnusedSlotsReduced,
} from "../generated/KYCRoleProviderFactory/KYCRoleProviderFactory";
import * as registry from "../src/kyc-registry";
import * as factory from "../src/kyc-policy-factory";
import { KYCAccount, KYCFlagBank, KYCRegistry, RoleProviderFactory } from "../generated/schema";
import {
  createHooksInstance,
  generateHooksInstanceId,
  generateRoleProviderId,
} from "../generated/UncrashableEntityHelpers";
import {
  RoleProviderAdded,
  RoleProviderRemoved,
} from "../generated/templates/CombinedHooks/CombinedHooks";
import { handleRoleProviderAdded, handleRoleProviderRemoved } from "../src/hooks-instance";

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

function addr(a: Address): ethereum.Value {
  return ethereum.Value.fromAddress(a);
}
function uint(n: i32): ethereum.Value {
  return ethereum.Value.fromUnsignedBigInt(BigInt.fromI32(n));
}
function event(
  address: Address,
  index: i32,
  values: ethereum.Value[] = [],
  block: i32 = 100
): ethereum.Event {
  let result = newMockEvent();
  result.address = address;
  result.block.number = BigInt.fromI32(block);
  result.block.timestamp = BigInt.fromI32(block * 10);
  result.transaction.hash = Bytes.fromHexString(TX);
  result.logIndex = BigInt.fromI32(index);
  result.parameters = new Array<ethereum.EventParam>();
  for (let i = 0; i < values.length; i++)
    result.parameters.push(new ethereum.EventParam(i.toString(), values[i]));
  return result;
}
function useSource(
  address: Address,
  registryAddress: Address = REGISTRY,
  target: bool = true
): void {
  let context = new DataSourceContext();
  context.setString("initialAdministrator", ADMIN.toHexString());
  context.setString("registry", registryAddress.toHexString());
  context.setString("deploymentTarget", target ? "true" : "false");
  context.setString("deployTxHash", TX);
  dataSourceMock.setAddressAndContext(address.toHexString(), context);
}

afterEach(() => {
  clearStore();
  dataSourceMock.resetValues();
});

test("a cleared flag loses its expiry even when granted again in the same block", () => {
  useSource(REGISTRY);
  registry.handleDeployment(event(REGISTRY, 0).block);
  registry.handleLenderRegistered(
    changetype<LenderRegistered>(event(REGISTRY, 1, [addr(BORROWER)]))
  );
  let high = BigInt.fromI32(1).leftShift(255);
  let flags = ethereum.Value.fromUnsignedBigInt(high.plus(BigInt.fromI32(1)));
  let id = REGISTRY.toHexString() + "-" + BORROWER.toHexString();
  let bank = id + "-12";
  registry.handleBankUpdated(
    changetype<BankUpdated>(
      event(REGISTRY, 2, [addr(ADMIN), addr(BORROWER), uint(12), uint(0), flags, uint(3)])
    )
  );
  registry.handleBitExpiryUpdated(
    changetype<BitExpiryUpdated>(
      event(REGISTRY, 3, [addr(ADMIN), addr(BORROWER), uint(12), uint(255), uint(900)])
    )
  );
  registry.handleBitExpiryUpdated(
    changetype<BitExpiryUpdated>(
      event(REGISTRY, 4, [addr(ADMIN), addr(BORROWER), uint(12), uint(0), uint(850)])
    )
  );
  registry.handleBankUpdated(
    changetype<BankUpdated>(
      event(REGISTRY, 5, [addr(ADMIN), addr(BORROWER), uint(12), flags, uint(1), uint(3)])
    )
  );
  registry.handleBankUpdated(
    changetype<BankUpdated>(
      event(REGISTRY, 6, [addr(ADMIN), addr(BORROWER), uint(12), uint(1), flags, uint(4)])
    )
  );
  assert.fieldEquals("KYCFlagBank", bank, "expiringMask", "1");
  assert.fieldEquals("KYCFlagBank", bank, "lastSourceId", "4");
  assert.notInStore("KYCBitExpiry", bank + "-255");
  assert.fieldEquals("KYCBitExpiry", bank + "-0", "expiresAt", "850");
  registry.handleBankUpdated(
    changetype<BankUpdated>(
      event(REGISTRY, 7, [addr(ADMIN), addr(BORROWER), uint(12), flags, uint(0), uint(4)])
    )
  );
  assert.fieldEquals("KYCAccount", id, "registered", "true");
  registry.handleLenderRemoved(
    changetype<LenderRemoved>(event(REGISTRY, 8, [addr(ADMIN), addr(BORROWER)]))
  );
  assert.fieldEquals("KYCAccount", id, "registered", "false");
  registry.handleAdministratorTransferred(
    changetype<RegistryTransferred>(event(REGISTRY, 9, [addr(ADMIN), addr(BORROWER)]))
  );
  registry.handleDeployment(event(REGISTRY, 10).block);
  assert.fieldEquals(
    "KYCRegistry",
    REGISTRY.toHexString(),
    "administrator",
    BORROWER.toHexString()
  );
});

test("constructor approvals and later immutable policies are discoverable from the factory", () => {
  useSource(FACTORY);
  factory.handleHooksFactoryUpdated(
    changetype<HooksFactoryUpdated>(
      event(FACTORY, 0, [addr(ADMIN), addr(HOOKS_FACTORY), ethereum.Value.fromBoolean(true)])
    )
  );
  factory.handleDeployment(event(FACTORY, 1).block);
  let factoryId = FACTORY.toHexString();
  assert.fieldEquals("RoleProviderFactory", factoryId, "registry", REGISTRY.toHexString());
  assert.fieldEquals(
    "KYCHooksFactoryApproval",
    factoryId + "-" + HOOKS_FACTORY.toHexString(),
    "allowed",
    "true"
  );
  let bank = new ethereum.Tuple();
  bank.push(uint(2));
  bank.push(ethereum.Value.fromUnsignedBigInt(BigInt.fromI32(1).leftShift(200)));
  bank.push(uint(7));
  let hash = ethereum.Value.fromFixedBytes(Bytes.fromHexString(TX));
  factory.handleRoleProviderDeployed(
    changetype<RoleProviderDeployed>(
      event(FACTORY, 2, [
        addr(POLICY),
        hash,
        ethereum.Value.fromString("Demo policy"),
        ethereum.Value.fromTupleArray([bank]),
      ])
    )
  );
  let provider = POLICY.toHexString();
  assert.fieldEquals("RoleProviderInstance", provider, "kind", "KYC_POLICY");
  assert.fieldEquals("RoleProviderInstance", provider, "deployer", ADMIN.toHexString());
  assert.fieldEquals("RoleProviderInstance", provider, "policyHash", TX);
  assert.fieldEquals("RoleProviderInstance", provider, "attachmentEnabled", "true");
  assert.fieldEquals(
    "KYCBankPolicy",
    provider + "-2",
    "requiredMask",
    BigInt.fromI32(1)
      .leftShift(200)
      .toString()
  );
  factory.handleProviderAttachmentEnabledUpdated(
    changetype<ProviderAttachmentEnabledUpdated>(
      event(FACTORY, 3, [addr(ADMIN), addr(POLICY), ethereum.Value.fromBoolean(false)])
    )
  );
  assert.fieldEquals("RoleProviderInstance", provider, "attachmentEnabled", "false");
  assert.fieldEquals("KYCBankPolicy", provider + "-2", "forbiddenMask", "7");
});

test("replays inline and over-cap reclaims, migration and the last-slot issuance boundary", () => {
  useSource(FACTORY);
  factory.handleDeployment(event(FACTORY, 0).block);
  let hooks = FACTORY.toHexString() + "-" + HOOKS.toHexString();
  let owner = FACTORY.toHexString() + "-" + BORROWER.toHexString();
  let next = FACTORY.toHexString() + "-" + ADMIN.toHexString();
  factory.handleHooksAuthorized(
    changetype<HooksAuthorized>(
      event(FACTORY, 1, [addr(HOOKS_FACTORY), addr(HOOKS), addr(BORROWER), uint(0), uint(1)])
    )
  );
  factory.handleClosedMarketSlotReclaimed(
    changetype<ClosedMarketSlotReclaimed>(
      event(FACTORY, 2, [addr(HOOKS), addr(MARKET), addr(BORROWER), uint(0)])
    )
  );
  assert.fieldEquals("KYCBorrowerAllowance", owner, "usedSlots", "0");
  assert.fieldEquals("KYCHooksAuthorization", hooks, "authorized", "false");
  factory.handleBorrowerAllowanceUpdated(
    changetype<BorrowerAllowanceUpdated>(
      event(FACTORY, 3, [addr(ADMIN), addr(BORROWER), uint(0), uint(3)])
    )
  );
  factory.handleHooksAuthorized(
    changetype<HooksAuthorized>(
      event(FACTORY, 4, [addr(HOOKS_FACTORY), addr(HOOKS), addr(BORROWER), uint(1), uint(4)])
    )
  );
  factory.handleUnusedSlotsReduced(
    changetype<UnusedSlotsReduced>(
      event(FACTORY, 5, [addr(HOOKS), addr(BORROWER), uint(4), uint(3)])
    )
  );
  // The fourth deployed market is over cap. Reclaiming index 1 emits these logs in order.
  factory.handleHooksAuthorized(
    changetype<HooksAuthorized>(
      event(FACTORY, 6, [addr(HOOKS_FACTORY), addr(HOOKS), addr(BORROWER), uint(3), uint(4)])
    )
  );
  factory.handleClosedMarketSlotReclaimed(
    changetype<ClosedMarketSlotReclaimed>(
      event(FACTORY, 7, [addr(HOOKS), addr(MARKET_2), addr(BORROWER), uint(1)])
    )
  );
  assert.fieldEquals("KYCBorrowerAllowance", owner, "usedSlots", "2");
  factory.handleBorrowerAllowanceUpdated(
    changetype<BorrowerAllowanceUpdated>(
      event(FACTORY, 8, [addr(ADMIN), addr(ADMIN), uint(0), uint(2)])
    )
  );
  factory.handleHooksBorrowerMigrated(
    changetype<HooksBorrowerMigrated>(
      event(FACTORY, 9, [addr(ADMIN), addr(HOOKS), addr(BORROWER), addr(ADMIN), uint(2)])
    )
  );
  assert.fieldEquals("KYCBorrowerAllowance", owner, "usedSlots", "0");
  assert.fieldEquals("KYCBorrowerAllowance", next, "usedSlots", "2");
  assert.fieldEquals("KYCHooksAuthorization", hooks, "borrower", next);
  factory.handleClosedMarketSlotReclaimed(
    changetype<ClosedMarketSlotReclaimed>(
      event(FACTORY, 10, [addr(HOOKS), addr(MARKET_3), addr(ADMIN), uint(2)])
    )
  );
  assert.fieldEquals("KYCHooksAuthorization", hooks, "authorized", "true");
  factory.handleClosedMarketSlotReclaimed(
    changetype<ClosedMarketSlotReclaimed>(
      event(FACTORY, 11, [addr(HOOKS), addr(MARKET_4), addr(ADMIN), uint(3)])
    )
  );
  assert.fieldEquals("KYCBorrowerAllowance", next, "usedSlots", "0");
  assert.fieldEquals("KYCHooksAuthorization", hooks, "authorized", "false");
  assert.entityCount("KYCClosedMarketReclaim", 4);
});

test("retains every write, distinguishes changes, and preserves the raw RedStone flag through expiry updates", () => {
  useSource(REGISTRY);
  let id = REGISTRY.toHexString() + "-" + BORROWER.toHexString();
  let bank = id + "-0";
  let flag = BigInt.fromI32(1).leftShift(160);
  let flags = ethereum.Value.fromUnsignedBigInt(flag);
  registry.handleBankUpdated(
    changetype<BankUpdated>(
      event(REGISTRY, 1, [addr(ADMIN), addr(BORROWER), uint(0), uint(0), uint(0), uint(3)])
    )
  );
  assert.fieldEquals("KYCAccount", id, "registered", "false");
  assert.assertTrue(KYCFlagBank.load(bank)!.lastChangedBlock === null);
  assert.assertTrue(KYCAccount.load(id)!.lastChangedBlock === null);

  registry.handleLenderRegistered(
    changetype<LenderRegistered>(event(REGISTRY, 2, [addr(BORROWER)], 101))
  );
  registry.handleBankUpdated(
    changetype<BankUpdated>(
      event(REGISTRY, 3, [addr(ADMIN), addr(BORROWER), uint(0), uint(0), flags, uint(3)], 101)
    )
  );
  registry.handleBankUpdated(
    changetype<BankUpdated>(
      event(REGISTRY, 4, [addr(ADMIN), addr(BORROWER), uint(0), flags, flags, uint(2)], 102)
    )
  );
  assert.fieldEquals("KYCFlagBank", bank, "flags", flag.toString());
  assert.fieldEquals("KYCFlagBank", bank, "lastWrittenTimestamp", "1020");
  assert.fieldEquals("KYCFlagBank", bank, "lastChangedTimestamp", "1010");
  assert.fieldEquals("KYCAccount", id, "lastChangedBlock", "101");
  assert.fieldEquals("KYCFlagBank", bank, "lastSourceId", "2");
  assert.fieldEquals("KYCRegistryEvent", TX + "-3", "sourceId", "3");
  assert.fieldEquals("KYCRegistryEvent", TX + "-4", "previousFlags", flag.toString());

  for (let i = 0; i < 2; i++) {
    registry.handleBitExpiryUpdated(
      changetype<BitExpiryUpdated>(
        event(
          REGISTRY,
          5 + i,
          [addr(ADMIN), addr(BORROWER), uint(0), uint(160), uint(1600)],
          103 + i
        )
      )
    );
  }
  assert.fieldEquals("KYCFlagBank", bank, "expiringMask", flag.toString());
  assert.fieldEquals("KYCFlagBank", bank, "lastChangedBlock", "103");
  registry.handleBitExpiryUpdated(
    changetype<BitExpiryUpdated>(
      event(REGISTRY, 7, [addr(ADMIN), addr(BORROWER), uint(0), uint(160), uint(0)], 105)
    )
  );
  assert.notInStore("KYCBitExpiry", bank + "-160");
  assert.fieldEquals("KYCFlagBank", bank, "expiringMask", "0");
  assert.fieldEquals("KYCFlagBank", bank, "lastWrittenBlock", "102");
  assert.fieldEquals("KYCAccount", id, "lastChangedTimestamp", "1050");
  assert.entityCount("KYCRegistryEvent", 7);
});

test("keeps generations separate when the same wallet, borrower and hooks use both pairs", () => {
  let oldRegistry = Address.fromString("0x14cf89a3ab6d624236fc10b6c8148e5a845861d2");
  let oldFactory = Address.fromString("0xa658f9c41a93be2b2e75c0c759c6ee42777515e8");
  useSource(oldRegistry, oldRegistry, false);
  registry.handleDeployment(event(oldRegistry, 0, [], 12236617).block);
  registry.handleKeeperUpdated(
    changetype<KeeperUpdated>(
      event(oldRegistry, 1, [addr(ADMIN), addr(ADMIN), ethereum.Value.fromBoolean(true)], 12241759)
    )
  );
  registry.handleLenderRegistered(
    changetype<LenderRegistered>(event(oldRegistry, 2, [addr(BORROWER)]))
  );
  registry.handleBankUpdated(
    changetype<BankUpdated>(
      event(oldRegistry, 3, [addr(ADMIN), addr(BORROWER), uint(0), uint(0), uint(5), uint(1)])
    )
  );
  useSource(REGISTRY);
  registry.handleLenderRegistered(
    changetype<LenderRegistered>(event(REGISTRY, 4, [addr(BORROWER)]))
  );
  assert.fieldEquals("KYCRegistry", oldRegistry.toHexString(), "deployedAtBlock", "12236617");
  assert.fieldEquals("KYCRegistry", oldRegistry.toHexString(), "deploymentTarget", "false");
  assert.fieldEquals("KYCRegistry", REGISTRY.toHexString(), "deploymentTarget", "true");
  let wallet = "-" + BORROWER.toHexString();
  assert.fieldEquals("KYCFlagBank", oldRegistry.toHexString() + wallet + "-0", "flags", "5");
  assert.notInStore("KYCFlagBank", REGISTRY.toHexString() + wallet + "-0");

  useSource(oldFactory, oldRegistry, false);
  factory.handleDeployment(event(oldFactory, 0).block);
  factory.handleBorrowerAllowanceUpdated(
    changetype<BorrowerAllowanceUpdated>(
      event(oldFactory, 5, [addr(ADMIN), addr(BORROWER), uint(0), uint(3)])
    )
  );
  factory.handleHooksAuthorized(
    changetype<HooksAuthorized>(
      event(oldFactory, 6, [addr(HOOKS_FACTORY), addr(HOOKS), addr(BORROWER), uint(0), uint(2)])
    )
  );
  useSource(FACTORY);
  factory.handleDeployment(event(FACTORY, 0).block);
  factory.handleBorrowerAllowanceUpdated(
    changetype<BorrowerAllowanceUpdated>(
      event(FACTORY, 7, [addr(ADMIN), addr(BORROWER), uint(0), uint(1)])
    )
  );
  factory.handleHooksAuthorized(
    changetype<HooksAuthorized>(
      event(FACTORY, 8, [addr(HOOKS_FACTORY), addr(HOOKS), addr(BORROWER), uint(0), uint(1)])
    )
  );
  factory.handleUnusedSlotsReduced(
    changetype<UnusedSlotsReduced>(
      event(FACTORY, 9, [addr(HOOKS), addr(BORROWER), uint(1), uint(0)])
    )
  );
  assert.fieldEquals(
    "RoleProviderFactory",
    oldFactory.toHexString(),
    "registry",
    oldRegistry.toHexString()
  );
  assert.fieldEquals("RoleProviderFactory", oldFactory.toHexString(), "deploymentTarget", "false");
  assert.fieldEquals("KYCBorrowerAllowance", oldFactory.toHexString() + wallet, "usedSlots", "2");
  assert.fieldEquals("KYCBorrowerAllowance", FACTORY.toHexString() + wallet, "usedSlots", "0");
  assert.fieldEquals(
    "KYCHooksAuthorization",
    oldFactory.toHexString() + "-" + HOOKS.toHexString(),
    "authorized",
    "true"
  );
  assert.notInStore("KYCHooksAuthorization", FACTORY.toHexString() + "-" + HOOKS.toHexString());
  assert.fieldEquals("KYCFactoryEvent", TX + "-9", "newApprovedMarketCount", "0");
});

test("records both administrator handoffs, keeper revocation and slot controls", () => {
  let request = [addr(ADMIN), addr(Address.zero()), addr(BORROWER)];
  let pair = [addr(ADMIN), addr(BORROWER)];
  useSource(REGISTRY);
  registry.handleAdministratorTransferRequested(
    changetype<RegistryRequested>(event(REGISTRY, 1, request))
  );
  registry.handleAdministratorTransferCancelled(
    changetype<RegistryCancelled>(event(REGISTRY, 2, pair))
  );
  assert.assertTrue(KYCRegistry.load(REGISTRY.toHexString())!.pendingAdministrator === null);
  registry.handleAdministratorTransferRequested(
    changetype<RegistryRequested>(event(REGISTRY, 3, request))
  );
  registry.handleAdministratorTransferred(
    changetype<RegistryTransferred>(event(REGISTRY, 4, pair))
  );
  registry.handleKeeperUpdated(
    changetype<KeeperUpdated>(
      event(REGISTRY, 5, [addr(BORROWER), addr(ADMIN), ethereum.Value.fromBoolean(false)])
    )
  );
  assert.fieldEquals(
    "KYCKeeper",
    REGISTRY.toHexString() + "-" + ADMIN.toHexString(),
    "allowed",
    "false"
  );
  assert.fieldEquals(
    "KYCRegistryEvent",
    TX + "-2",
    "previousPendingAdministrator",
    BORROWER.toHexString()
  );
  assert.entityCount("KYCRegistryEvent", 5);

  useSource(FACTORY);
  factory.handleAdministratorTransferRequested(
    changetype<AdministratorTransferRequested>(event(FACTORY, 6, request))
  );
  factory.handleAdministratorTransferCancelled(
    changetype<AdministratorTransferCancelled>(event(FACTORY, 7, pair))
  );
  assert.assertTrue(RoleProviderFactory.load(FACTORY.toHexString())!.pendingAdministrator === null);
  factory.handleAdministratorTransferRequested(
    changetype<AdministratorTransferRequested>(event(FACTORY, 8, request))
  );
  factory.handleAdministratorTransferred(
    changetype<AdministratorTransferred>(event(FACTORY, 9, pair))
  );
  factory.handleSlotReclamationEnabledUpdated(
    changetype<SlotReclamationEnabledUpdated>(
      event(FACTORY, 10, [addr(BORROWER), ethereum.Value.fromBoolean(false)])
    )
  );
  assert.fieldEquals(
    "RoleProviderFactory",
    FACTORY.toHexString(),
    "administrator",
    BORROWER.toHexString()
  );
  assert.fieldEquals(
    "RoleProviderFactory",
    FACTORY.toHexString(),
    "slotReclamationEnabled",
    "false"
  );
  assert.fieldEquals("KYCFactoryEvent", TX + "-9", "newAdministrator", BORROWER.toHexString());
  assert.entityCount("KYCFactoryEvent", 5);
});

test("resolves an early attachment and preserves the policy across zero-TTL removal and reattachment", () => {
  createHooksInstance(generateHooksInstanceId(HOOKS), {
    address: HOOKS,
    name: "role provider test hooks",
    kind: "PeriodicTerm",
    marketKind: "STANDARD",
    generation: "test",
    abiFamily: "test",
    eventGeneration: "LEGACY",
    borrower: BORROWER,
    administrator: BORROWER,
    deployer: BORROWER,
    version: "PeriodicTermHooks",
    providerMetadataState: "UNKNOWN",
    hooksTemplate: "hooks-template",
    templateRegistration: "template-registration",
    hooksFactory: "hooks-factory",
    deployedAtBlock: BigInt.zero(),
    deployedAtTimestamp: BigInt.zero(),
    deployedAtTransaction: Address.zero(),
    deployedAtLogIndex: BigInt.zero(),
  });
  let attachment = generateRoleProviderId(HOOKS, POLICY);
  let provider = POLICY.toHexString();
  let missing = uint(16777215);
  let add = [addr(POLICY), uint(0), uint(0), missing];
  handleRoleProviderAdded(changetype<RoleProviderAdded>(event(HOOKS, 1, add)));
  assert.fieldEquals("RoleProvider", attachment, "providerInstance", provider);
  assert.fieldEquals("RoleProviderInstance", provider, "kind", "UNKNOWN");
  useSource(FACTORY);
  let bank = new ethereum.Tuple();
  bank.push(uint(0));
  bank.push(uint(32));
  bank.push(uint(1));
  factory.handleRoleProviderDeployed(
    changetype<RoleProviderDeployed>(
      event(FACTORY, 2, [
        addr(POLICY),
        ethereum.Value.fromFixedBytes(Bytes.fromHexString(TX)),
        ethereum.Value.fromString("Example"),
        ethereum.Value.fromTupleArray([bank]),
      ])
    )
  );
  handleRoleProviderRemoved(
    changetype<RoleProviderRemoved>(event(HOOKS, 3, [addr(POLICY), missing, uint(0)]))
  );
  assert.fieldEquals("RoleProvider", attachment, "isApproved", "false");
  handleRoleProviderAdded(changetype<RoleProviderAdded>(event(HOOKS, 4, add)));
  assert.fieldEquals("RoleProvider", attachment, "isApproved", "true");
  assert.fieldEquals("RoleProvider", attachment, "timeToLive", "0");
  assert.fieldEquals("RoleProviderInstance", provider, "kind", "KYC_POLICY");
  assert.fieldEquals("RoleProviderInstance", provider, "deploymentFactory", FACTORY.toHexString());
  assert.entityCount("RoleProviderInstance", 1);
  assert.entityCount("RoleProviderAdded", 2);
});
