import {
  assert,
  clearStore,
  describe,
  test,
} from "matchstick-as/assembly";
import { Address, BigInt, Bytes, ethereum } from "@graphprotocol/graph-ts";
import { generateHooksConfigId, generateMarketId } from "../generated/UncrashableEntityHelpers";
import { AnnualInterestUnitsReductionProposed } from "../generated/templates/CombinedHooksV2_5Units/CombinedHooksV2_5";
import { AnnualInterestUnitsAndReserveRatioBipsUpdated } from "../generated/templates/WildcatMarketV2_5Units/WildcatMarketV2_5";
import { handleAnnualInterestUnitsReductionProposed } from "../src/hooks-instance-v2-5";
import { handleAnnualInterestUnitsAndReserveRatioBipsUpdated } from "../src/wildcat-market-v2-5";
import { HooksTemplate, HooksTemplateRegistration } from "../generated/schema";
import {
  handleMarketDeployed,
  handleMarketDeploymentConfig,
  handleMarketHooksData,
  handleMarketRepaymentTerms,
  handleHooksTemplateInitCodeHashRecorded,
  handleRevolvingMarketDeployed,
} from "../src/hooks-factory-v2-5";
import {
  createV25Event,
  pushAddress,
  pushBigInt,
  pushString,
  seedToken,
  seedV25Factory,
  seedV25Hooks,
} from "./v2-5-test-utils";
import { generateEventId } from "../src/utils";

const STANDARD_FACTORY = Address.fromString(
  "0x000000000000000000000000000000000000e001"
);
const REVOLVING_FACTORY = Address.fromString(
  "0x000000000000000000000000000000000000e002"
);
const TEMPLATE = Address.fromString(
  "0x000000000000000000000000000000000000e003"
);
const STANDARD_HOOKS = Address.fromString(
  "0x000000000000000000000000000000000000e004"
);
const REVOLVING_HOOKS = Address.fromString(
  "0x000000000000000000000000000000000000e005"
);
const STANDARD_MARKET = Address.fromString(
  "0x000000000000000000000000000000000000e006"
);
const REVOLVING_MARKET = Address.fromString(
  "0x000000000000000000000000000000000000e007"
);
const BORROWER = Address.fromString(
  "0x000000000000000000000000000000000000e008"
);
const REGISTRY = Address.fromString(
  "0x000000000000000000000000000000000000e009"
);
const ASSET = Address.fromString(
  "0x000000000000000000000000000000000000e00a"
);
const FEE_RECIPIENT = Address.fromString(
  "0x000000000000000000000000000000000000e00b"
);

function marketDeployedEvent(
  factory: Address,
  hooks: Address,
  market: Address,
  logIndex: i32
): ethereum.Event {
  let event = createV25Event(factory, logIndex);
  pushAddress(event, "hooksTemplate", TEMPLATE);
  pushAddress(event, "hooksInstance", hooks);
  pushAddress(event, "market", market);
  pushAddress(event, "borrower", BORROWER);
  pushAddress(event, "borrowerPrincipal", BORROWER);
  pushAddress(event, "borrowerIdentityRegistry", REGISTRY);
  pushString(event, "name", "v2.5 test market");
  pushString(event, "symbol", "mUSDC");
  pushAddress(event, "asset", ASSET);
  pushBigInt(event, "requestedHooks", BigInt.zero());
  pushBigInt(event, "hooks", BigInt.zero());
  return event;
}

function deploymentConfigEvent(
  factory: Address,
  market: Address,
  logIndex: i32,
  units: i32 = -1
): ethereum.Event {
  let event = createV25Event(factory, logIndex);
  pushAddress(event, "market", market);
  pushBigInt(event, "maxTotalSupply", BigInt.fromI32(1_000_000));
  if (units >= 0) {
    pushBigInt(event, "annualInterestUnits", BigInt.fromI32(units));
  } else {
    pushBigInt(event, "annualInterestBips", BigInt.fromI32(500));
  }
  pushBigInt(event, "delinquencyFeeBips", BigInt.fromI32(100));
  pushBigInt(event, "withdrawalBatchDuration", BigInt.fromI32(3_600));
  pushBigInt(event, "reserveRatioBips", BigInt.fromI32(1_000));
  pushBigInt(event, "delinquencyGracePeriod", BigInt.fromI32(86_400));
  pushAddress(event, "feeRecipient", FEE_RECIPIENT);
  pushBigInt(event, "protocolFeeBips", BigInt.fromI32(50));
  pushAddress(event, "originationFeeAsset", Address.zero());
  pushBigInt(event, "originationFeeAmount", BigInt.zero());
  return event;
}

function hooksDataEvent(
  factory: Address,
  market: Address,
  logIndex: i32
): ethereum.Event {
  let event = createV25Event(factory, logIndex);
  pushAddress(event, "market", market);
  event.parameters.push(
    new ethereum.EventParam(
      "hooksData",
      ethereum.Value.fromBytes(
        Bytes.fromHexString(
          "0x00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"
        )
      )
    )
  );
  return event;
}

describe("v2.5 market deployment events", () => {
  test("finalizes standard deployment regardless of bundle event order", () => {
    clearStore();
    seedV25Factory(STANDARD_FACTORY, "STANDARD");
    seedV25Hooks(STANDARD_FACTORY, TEMPLATE, STANDARD_HOOKS, BORROWER);
    seedToken(ASSET);

    handleMarketDeployed(
      marketDeployedEvent(STANDARD_FACTORY, STANDARD_HOOKS, STANDARD_MARKET, 1)
    );
    handleMarketHooksData(
      hooksDataEvent(STANDARD_FACTORY, STANDARD_MARKET, 2)
    );
    assert.notInStore("Market", generateMarketId(STANDARD_MARKET));

    handleMarketDeploymentConfig(
      deploymentConfigEvent(STANDARD_FACTORY, STANDARD_MARKET, 3)
    );

    assert.fieldEquals(
      "Market",
      generateMarketId(STANDARD_MARKET),
      "borrower",
      BORROWER.toHexString()
    );
    assert.fieldEquals(
      "Market",
      generateMarketId(STANDARD_MARKET),
      "borrowerPrincipal",
      BORROWER.toHexString()
    );
    assert.fieldEquals(
      "Market",
      generateMarketId(STANDARD_MARKET),
      "borrowerIdentityRegistryAddress",
      REGISTRY.toHexString()
    );
    assert.fieldEquals(
      "Market",
      generateMarketId(STANDARD_MARKET),
      "eventGeneration",
      "V2_5"
    );
    assert.fieldEquals(
      "Market",
      generateMarketId(STANDARD_MARKET),
      "createdAtLogIndex",
      "1"
    );
    assert.notInStore(
      "PendingMarketDeployment",
      generateMarketId(STANDARD_MARKET)
    );
    assert.entityCount("MarketDeployed", 1);
    assert.entityCount("MarketDeploymentConfig", 1);
    assert.entityCount("MarketHooksData", 1);
    let terms = createV25Event(STANDARD_FACTORY, 4);
    pushAddress(terms, "market", STANDARD_MARKET);
    pushBigInt(terms, "repaymentDate", BigInt.fromI32(2000));
    pushBigInt(terms, "repaymentPeriod", BigInt.fromI32(300));
    handleMarketRepaymentTerms(terms);
    assert.fieldEquals("Market", generateMarketId(STANDARD_MARKET), "repaymentDeadline", "2300");
    assert.fieldEquals("MarketSnapshot", generateMarketId(STANDARD_MARKET), "withdrawalRemainder", "0");
    assert.fieldEquals("MarketRepaymentTerms", generateEventId(terms), "repaymentDate", "2000");
  });

  test("preserves 20 ppm rates and clears a proposal even when whole bips do not change", () => {
    clearStore();
    let factory = seedV25Factory(REVOLVING_FACTORY, "REVOLVING");
    factory.abiFamily = "hooks-v2-5-units";
    factory.generation = "v2.5.12";
    factory.save();
    let hooks = seedV25Hooks(REVOLVING_FACTORY, TEMPLATE, REVOLVING_HOOKS, BORROWER);
    hooks.abiFamily = factory.abiFamily;
    hooks.save();
    let template = HooksTemplate.load(TEMPLATE.toHexString())!;
    template.abiFamily = factory.abiFamily;
    template.save();
    seedToken(ASSET);

    let id = generateMarketId(REVOLVING_MARKET);
    handleMarketDeployed(marketDeployedEvent(REVOLVING_FACTORY, REVOLVING_HOOKS, REVOLVING_MARKET, 1));
    let config = deploymentConfigEvent(REVOLVING_FACTORY, REVOLVING_MARKET, 2, 5003);
    handleMarketDeploymentConfig(config);
    handleMarketHooksData(hooksDataEvent(REVOLVING_FACTORY, REVOLVING_MARKET, 3));
    assert.notInStore("Market", id);
    let revolving = createV25Event(REVOLVING_FACTORY, 4);
    pushAddress(revolving, "market", REVOLVING_MARKET);
    pushBigInt(revolving, "commitmentFeeUnits", BigInt.fromI32(1001));
    handleRevolvingMarketDeployed(revolving);

    assert.fieldEquals("MarketDeploymentConfig", generateEventId(config), "annualInterestUnits", "5003");
    assert.fieldEquals("RevolvingMarketDeployment", generateEventId(revolving), "commitmentFeeUnits", "1001");
    assert.fieldEquals("Market", id, "annualInterestUnits", "5003");
    assert.fieldEquals("Market", id, "annualInterestBips", "1000");
    assert.fieldEquals("Market", id, "commitmentFeeUnits", "1001");
    assert.fieldEquals("MarketSnapshot", id, "commitmentFeeBips", "200");

    let proposal = createV25Event(REVOLVING_HOOKS, 5);
    pushAddress(proposal, "market", REVOLVING_MARKET);
    pushBigInt(proposal, "annualInterestUnits", BigInt.fromI32(5002));
    pushBigInt(proposal, "proposalTimestamp", BigInt.fromI32(1000));
    pushBigInt(proposal, "responseWindowStart", BigInt.fromI32(1200));
    pushBigInt(proposal, "responseWindowEnd", BigInt.fromI32(1300));
    handleAnnualInterestUnitsReductionProposed(changetype<AnnualInterestUnitsReductionProposed>(proposal));
    let configId = generateHooksConfigId(REVOLVING_MARKET);
    assert.fieldEquals("HooksConfig", configId, "pendingAprChangeAnnualInterestUnits", "5002");
    assert.fieldEquals("HooksConfig", configId, "pendingAprChangeAnnualInterestBips", "1000");

    let update = createV25Event(REVOLVING_MARKET, 6);
    pushAddress(update, "caller", BORROWER);
    pushBigInt(update, "previousAnnualInterestUnits", BigInt.fromI32(5003));
    pushBigInt(update, "newAnnualInterestUnits", BigInt.fromI32(5002));
    pushBigInt(update, "previousReserveRatioBips", BigInt.fromI32(1000));
    pushBigInt(update, "newReserveRatioBips", BigInt.fromI32(1500));
    handleAnnualInterestUnitsAndReserveRatioBipsUpdated(
      changetype<AnnualInterestUnitsAndReserveRatioBipsUpdated>(update)
    );
    assert.fieldEquals("Market", id, "annualInterestUnits", "5002");
    assert.fieldEquals("MarketSnapshot", id, "annualInterestUnits", "5002");
    assert.fieldEquals("MarketSnapshot", id, "annualInterestBips", "1000");
    assert.fieldEquals("MarketSnapshot", id, "reserveRatioBips", "1500");
    assert.fieldEquals("HooksConfig", configId, "pendingAprChangeAnnualInterestUnits", "0");
    assert.fieldEquals("HooksConfig", configId, "pendingAprChangeProposalTimestamp", "0");
  });

  test("waits for revolving configuration before finalizing", () => {
    clearStore();
    seedV25Factory(REVOLVING_FACTORY, "REVOLVING");
    seedV25Hooks(REVOLVING_FACTORY, TEMPLATE, REVOLVING_HOOKS, BORROWER);
    seedToken(ASSET);

    handleMarketDeployed(
      marketDeployedEvent(
        REVOLVING_FACTORY,
        REVOLVING_HOOKS,
        REVOLVING_MARKET,
        1
      )
    );
    let revolving = createV25Event(REVOLVING_FACTORY, 2);
    pushAddress(revolving, "market", REVOLVING_MARKET);
    pushBigInt(revolving, "commitmentFeeBips", BigInt.fromI32(100));
    handleRevolvingMarketDeployed(revolving);
    handleMarketDeploymentConfig(
      deploymentConfigEvent(REVOLVING_FACTORY, REVOLVING_MARKET, 3)
    );
    assert.notInStore("Market", generateMarketId(REVOLVING_MARKET));

    handleMarketHooksData(
      hooksDataEvent(REVOLVING_FACTORY, REVOLVING_MARKET, 4)
    );

    assert.fieldEquals(
      "Market",
      generateMarketId(REVOLVING_MARKET),
      "marketKind",
      "REVOLVING"
    );
    assert.fieldEquals(
      "Market",
      generateMarketId(REVOLVING_MARKET),
      "commitmentFeeBips",
      "100"
    );
    assert.fieldEquals(
      "Market",
      generateMarketId(REVOLVING_MARKET),
      "drawnAmount",
      "0"
    );
    assert.notInStore(
      "PendingMarketDeployment",
      generateMarketId(REVOLVING_MARKET)
    );
    assert.entityCount("RevolvingMarketDeployment", 1);
    assert.fieldEquals("Market", generateMarketId(REVOLVING_MARKET), "annualInterestUnits", "2500");
    assert.fieldEquals("MarketSnapshot", generateMarketId(REVOLVING_MARKET), "commitmentFeeUnits", "500");
    let terms = createV25Event(REVOLVING_FACTORY, 5);
    pushAddress(terms, "market", REVOLVING_MARKET);
    pushBigInt(terms, "repaymentDate", BigInt.zero());
    pushBigInt(terms, "repaymentPeriod", BigInt.zero());
    handleMarketRepaymentTerms(terms);
    assert.fieldEquals("Market", generateMarketId(REVOLVING_MARKET), "repaymentDate", "0");
    assert.fieldEquals("Market", generateMarketId(REVOLVING_MARKET), "repaymentDeadline", "0");
    assert.fieldEquals("MarketSnapshot", generateMarketId(REVOLVING_MARKET), "defaultedAt", "0");
  });

  test("records creation-code commitments independently for each factory", () => {
    clearStore();
    seedV25Factory(STANDARD_FACTORY, "STANDARD");
    seedV25Factory(REVOLVING_FACTORY, "REVOLVING");
    seedV25Hooks(STANDARD_FACTORY, TEMPLATE, STANDARD_HOOKS, BORROWER);
    seedV25Hooks(REVOLVING_FACTORY, TEMPLATE, REVOLVING_HOOKS, BORROWER);
    let hash = Bytes.fromHexString("0x1111111111111111111111111111111111111111111111111111111111111111");
    let event = createV25Event(STANDARD_FACTORY, 1);
    pushAddress(event, "hooksTemplate", TEMPLATE);
    event.parameters.push(new ethereum.EventParam("initCodeHash", ethereum.Value.fromFixedBytes(hash)));
    handleHooksTemplateInitCodeHashRecorded(event);
    assert.fieldEquals("HooksTemplateRegistration", STANDARD_FACTORY.toHexString() + "-" + TEMPLATE.toHexString(), "initCodeHash", hash.toHexString());
    assert.fieldEquals("HooksTemplateInitCodeHashRecord", generateEventId(event), "hooksFactory", STANDARD_FACTORY.toHexString());
    assert.entityCount("HooksTemplateInitCodeHashRecord", 1);
    let otherId = REVOLVING_FACTORY.toHexString() + "-" + TEMPLATE.toHexString();
    let other = HooksTemplateRegistration.load(otherId) as HooksTemplateRegistration;
    assert.assertTrue(other.initCodeHash === null);
    event.address = REVOLVING_FACTORY;
    event.logIndex = BigInt.fromI32(2);
    handleHooksTemplateInitCodeHashRecorded(event);
    assert.fieldEquals("HooksTemplateRegistration", otherId, "initCodeHash", hash.toHexString());
    assert.entityCount("HooksTemplateInitCodeHashRecord", 2);
  });
});
