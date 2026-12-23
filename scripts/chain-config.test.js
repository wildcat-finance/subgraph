const assert = require("node:assert/strict");
const test = require("node:test");

const {
  configDigest,
  finalCollateralFactoryName,
  finalHooksFactoryName,
  finalWrapperFactoryName,
  listNetworks,
  loadAbiFamilies,
  loadAllChainConfigs,
  loadChainConfig,
  validateChainConfig
} = require("./chain-config");

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test("loads and validates every supported chain descriptor", () => {
  assert.deepEqual(listNetworks(), [
    "mainnet",
    "plasma-mainnet",
    "plasma-testnet",
    "sepolia"
  ]);
  const { configs } = loadAllChainConfigs();
  assert.equal(configs.length, 4);
  assert.ok(configs.every(({ configVersion }) => configVersion === 2));
  assert.deepEqual(
    configs.map(({ chainId }) => chainId).sort((a, b) => a - b),
    [1, 9745, 9746, 11155111]
  );
});

test("selects v2.5.12 targets and keeps factories with markets", () => {
  const { configs } = loadAllChainConfigs();
  for (const config of configs) {
    assert.equal(config.deploymentTargetsReady, true);
    const active = config.factories.filter(f => f.deploymentTarget);
    assert.deepEqual(active.map(f => f.marketKind), ["STANDARD", "REVOLVING"]);
    assert.ok(active.every(f => f.abiFamily === "hooks-v2-5-units" && f.generation === "v2.5.12"));
    assert.deepEqual(config.wrapperFactories.filter(f => f.deploymentTarget).map(f => f.label), ["wrapper-v2.5.12"]);
    assert.equal(config.features.wrappers, true);
    assert.equal(config.anchors.historicalSanctionsSentinels.length, 1);
    assert.equal(config.roleProviderFactories.filter(f => f.kind === "KYC_POLICY" && f.deploymentTarget).length, 1);
  }

  const sepolia = configs.find(({ network }) => network === "sepolia");
  assert.equal(sepolia.deploymentTargetsReady, true);
  assert.equal(sepolia.hooksTemplates.length, 34);
  assert.deepEqual(
    [...new Set(sepolia.hooksTemplates.map(({ kind }) => kind))].sort(),
    ["FixedTerm", "OpenTerm", "PeriodicTerm"]
  );
  assert.deepEqual(
    sepolia.factories
      .filter(factory => factory.deploymentTarget)
      .map(({ label, marketKind, abiFamily, address, startBlock }) => ({
        label,
        marketKind,
        abiFamily,
        address,
        startBlock
      })),
    [
      {
        label: "standard-v2.5.12",
        marketKind: "STANDARD",
        abiFamily: "hooks-v2-5-units",
        address: "0x390a76B321cC037762f2767D5596CB0967243D42",
        startBlock: 12394636
      },
      {
        label: "revolving-v2.5.12",
        marketKind: "REVOLVING",
        abiFamily: "hooks-v2-5-units",
        address: "0xcd51758B17B37ec667dc204E4Ad572AA47a97100",
        startBlock: 12394636
      }
    ]
  );
  assert.deepEqual(
    sepolia.wrapperFactories
      .filter(factory => factory.deploymentTarget)
      .map(({ label, address, startBlock }) => ({
        label,
        address,
        startBlock
      })),
    [
      {
        label: "wrapper-v2.5.12",
        address: "0xA3E98501daF81CA7E900219aF260eF9370c9bc91",
        startBlock: 12394632
      }
    ]
  );
  for (const label of [
    "standard-v2.5", "revolving-v2.5", "standard-v2.5.3", "revolving-v2.5.3",
    "standard-v2.5.4", "standard-v2.5.7", "revolving-v2.5.7", "standard-v2.5.9",
    "standard-v2.5.10", "revolving-v2.5.10"
  ]) {
    const predecessor = sepolia.factories.find(
      factory => factory.label === label
    );
    assert.equal(predecessor.indexed, true);
    assert.equal(predecessor.deploymentTarget, false);
    assert.equal(predecessor.lifecycle, "active");
  }
  for (const label of ["wrapper-v2.5", "wrapper-v2.5.3", "wrapper-v2.5.4", "wrapper-v2.5.7", "wrapper-v2.5.9", "wrapper-v2.5.10"]) {
    const predecessorWrapper = sepolia.wrapperFactories.find(
      factory => factory.label === label
    );
    assert.equal(predecessorWrapper.indexed, true);
    assert.equal(predecessorWrapper.deploymentTarget, false);
    assert.equal(predecessorWrapper.lifecycle, "active");
  }
  assert.deepEqual(
    sepolia.factories
      .filter(factory => !factory.indexed)
      .map(factory => factory.label),
    [
      "revolving-preview-2026-04-19",
      "standard-test-2024-08-05",
      "standard-test-2024-09-23",
      "standard-test-2024-11-21",
      "revolving-v2.5.4",
      "standard-v2.5.5",
      "revolving-v2.5.5",
      "revolving-v2.5.9"
    ]
  );
  assert.deepEqual(sepolia.wrapperFactories.filter(f => !f.indexed).map(f => f.label), ["wrapper-v2.5.5"]);
  assert.deepEqual(sepolia.borrowerIdentityRegistries, [
    {
      label: "borrower-identity-registry-v2.5",
      manifestName: "WildcatBorrowerIdentityRegistryV2_5",
      generation: "v2.5",
      address: "0xc2cF90781595203D1e75c28246b306C95d4b8b21",
      startBlock: 11559126,
      indexed: true,
      lifecycle: "active"
    },
    {
      "label": "borrower-identity-registry-v2.5.12",
      "manifestName": "WildcatBorrowerIdentityRegistryV2_5_12",
      "generation": "v2.5.12",
      "address": "0xe8B1F5c444B1E5000ed9F5f11de1846D97e924EA",
      "startBlock": 12394634,
      "indexed": true,
      "lifecycle": "active"
    }
  ]);
  assert.deepEqual(sepolia.roleProviderFactories.filter(factory => factory.kind === "ACCESS_LIST"), [
    {
      label: "access-list-role-provider-factory-v2.5",
      manifestName: "AccessListRoleProviderFactoryV2_5",
      kind: "ACCESS_LIST",
      generation: "v2.5",
      address: "0x92995EA2ba572E4Cb8bB41E30f813BeB77FD4974",
      startBlock: 11559128,
      indexed: true,
      lifecycle: "active"
    },
    {
      label: "access-list-role-provider-factory-v2.5.5",
      manifestName: "AccessListRoleProviderFactoryV2_5_5",
      kind: "ACCESS_LIST",
      generation: "v2.5.5",
      address: "0xE6D5bDd5011568C46fAf257cf426Ea822bC4255F",
      startBlock: 11831240,
      indexed: true,
      lifecycle: "active"
    },
    {
      "label": "access-list-role-provider-factory-v2.5.12",
      "manifestName": "AccessListRoleProviderFactoryV2_5_12",
      "generation": "v2.5.12",
      "address": "0xD8c3b98200179c77eab851D03bC095Fdfc60e302",
      "startBlock": 12394639,
      "indexed": true,
      "lifecycle": "active",
      "kind": "ACCESS_LIST"
    }
  ]);
  assert.deepEqual(sepolia.provenance, {
    "kind": "protocol-ceremony-handoff",
    "source": "v2-protocol/deployments/sepolia/v2.5.12/wildcat-v2.5.12-sepolia-handoff.json",
    "sourceRevision": "9b22172d91e050914fbd79c46440757f570afb90",
    "sha256": "c4623fbd98e59857c6e98abf36666928587f5e7b8bf56bf582c86545ee315148",
    "kycSha256": "f51770311e2efb7f08fbef96a53ba3186e647424951e173de170f5f6c04687ad"
  });
});

test("keeps legacy Plasma factories on the base hooked-market ABI", () => {
  const abiFamilies = loadAbiFamilies();
  for (const network of ["plasma-mainnet", "plasma-testnet"]) {
    const config = loadChainConfig(network, { abiFamilies });
    assert.deepEqual(
      config.factories.filter(f => !f.deploymentTarget).map(({ abiFamily }) => abiFamily),
      ["hooks-mainnet-current"]
    );
    assert.equal(
      abiFamilies[config.factories[0].abiFamily].hookedMarketAbi,
      "BASE"
    );
  }
});

test("routes Sepolia aliases to v2.5.12 factories", () => {
  const sepolia = loadChainConfig("sepolia");
  const standard = sepolia.factories.find(
    factory => factory.label === "standard-v2.5.12"
  );
  const revolving = sepolia.factories.find(
    factory => factory.label === "revolving-v2.5.12"
  );
  const wrapper = sepolia.wrapperFactories.find(
    factory => factory.label === "wrapper-v2.5.12"
  );
  assert.equal(finalHooksFactoryName(sepolia, standard), "HooksFactory");
  assert.equal(
    finalHooksFactoryName(sepolia, revolving),
    "HooksFactoryRevolving"
  );
  assert.equal(
    finalWrapperFactoryName(sepolia, wrapper),
    "Wildcat4626WrapperFactory"
  );
  assert.equal(
    finalCollateralFactoryName(sepolia, sepolia.collateralFactories[0]),
    "WildcatMarketCollateralFactory"
  );
  assert.equal(standard.deploymentTarget, true);
  assert.equal(revolving.deploymentTarget, true);
  assert.equal(wrapper.deploymentTarget, true);
});

test("computes a stable content digest", () => {
  const config = loadChainConfig("mainnet");
  const reordered = Object.fromEntries(Object.entries(config).reverse());
  assert.equal(configDigest(config), configDigest(reordered));
  const changed = clone(config);
  changed.features.analytics = false;
  assert.notEqual(configDigest(config), configDigest(changed));
});

test("rejects duplicate addresses across configured source types", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("mainnet", { abiFamilies }));
  config.wrapperFactories[0].address = config.factories[0].address;
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, { expectedNetwork: "mainnet" }),
    /duplicates address/
  );
});

test("rejects unknown role-provider factory kinds", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("mainnet", { abiFamilies }));
  config.roleProviderFactories.push({
    label: "unknown-role-provider",
    manifestName: "UnknownRoleProviderFactory",
    kind: "UNKNOWN",
    generation: "v2.5",
    address: "0x000000000000000000000000000000000000f008",
    startBlock: 0,
    indexed: true,
    lifecycle: "active"
  });
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, {
        expectedNetwork: "mainnet"
      }),
    /must be one of ACCESS_LIST, MERKLE, ERC20, ERC4626_ASSETS, ERC721, ERC1155/
  );
});

test("rejects duplicate and inconsistent hooks-template identities", () => {
  const abiFamilies = loadAbiFamilies();
  const duplicate = clone(loadChainConfig("sepolia", { abiFamilies }));
  duplicate.hooksTemplates[1].address = duplicate.hooksTemplates[0].address;
  assert.throws(
    () =>
      validateChainConfig(duplicate, abiFamilies, {
        expectedNetwork: "sepolia"
      }),
    /duplicates address/
  );

  const inconsistent = clone(loadChainConfig("sepolia", { abiFamilies }));
  inconsistent.hooksTemplates[0].version = "FixedTermHooks";
  assert.throws(
    () =>
      validateChainConfig(inconsistent, abiFamilies, {
        expectedNetwork: "sepolia"
      }),
    /must be OpenTermHooks for OpenTerm/
  );
});

test("rejects a deployment target before the chain target set is ready", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("mainnet", { abiFamilies }));
  config.deploymentTargetsReady = false;
  config.wrapperFactories.forEach(f => { f.deploymentTarget = false; });
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, { expectedNetwork: "mainnet" }),
    /cannot declare deployment targets/
  );
});

test("rejects a non-active deployment target", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("mainnet", { abiFamilies }));
  config.factories[0].deploymentTarget = true;
  config.factories[0].lifecycle = "historical";
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, { expectedNetwork: "mainnet" }),
    /deployment target must have an active lifecycle/
  );
});

test("rejects a wrapper deployment target before the chain target set is ready", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("mainnet", { abiFamilies }));
  config.deploymentTargetsReady = false;
  config.factories.forEach(f => { f.deploymentTarget = false; });
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, { expectedNetwork: "mainnet" }),
    /cannot declare deployment targets/
  );
});

test("requires one standard and one revolving target when marked ready", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("mainnet", { abiFamilies }));
  config.factories.find(f => f.marketKind === "REVOLVING").deploymentTarget = false;
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, { expectedNetwork: "mainnet" }),
    /exactly one REVOLVING deployment target/
  );
});

test("requires a wrapper target on wrapper-enabled chains when marked ready", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("sepolia", { abiFamilies }));
  config.wrapperFactories.forEach(factory => {
    factory.deploymentTarget = false;
  });
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, { expectedNetwork: "sepolia" }),
    /exactly one wrapper deployment target/
  );
});

test("rejects compatibility aliases that select unindexed factories", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("sepolia", { abiFamilies }));
  config.compatibility.canonicalFactoryByMarketKind.REVOLVING =
    "revolving-preview-2026-04-19";
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, { expectedNetwork: "sepolia" }),
    /must select an indexed factory/
  );
});

test("rejects factory metadata that cannot be encoded in mapping context", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("mainnet", { abiFamilies }));
  config.factories[0].generation = "v2|unexpected";
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, { expectedNetwork: "mainnet" }),
    /must not contain the factory-context separator/
  );
});

test("keeps every analytics price source explicit in chain configuration", () => {
  const mainnet = loadChainConfig("mainnet");
  assert.equal(mainnet.pricing.mode, "CHAINLINK");
  assert.equal(mainnet.pricing.directFeeds.length, 2);

  const sepolia = loadChainConfig("sepolia");
  assert.equal(sepolia.pricing.mode, "SYNTHETIC_TESTNET");
  assert.deepEqual(
    sepolia.pricing.syntheticPrices.map(({ symbol }) => symbol),
    ["USDC", "USDT", "DAI", "WETH", "WBTC", "ZRX"]
  );

  const plasmaMainnet = loadChainConfig("plasma-mainnet");
  assert.equal(plasmaMainnet.pricing.mode, "USD_PEG");
  assert.deepEqual(plasmaMainnet.pricing.stablecoins, [
    "0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb"
  ]);

  const plasmaTestnet = loadChainConfig("plasma-testnet");
  assert.equal(plasmaTestnet.pricing.mode, "USD_PEG");
  assert.equal(plasmaTestnet.pricing.stablecoins.length, 9);
  assert.equal(plasmaTestnet.pricing.directFeeds.length, 0);
  assert.equal(plasmaTestnet.pricing.syntheticPrices.length, 0);
});

test("rejects mixed or incomplete pricing modes", () => {
  const abiFamilies = loadAbiFamilies();
  const config = clone(loadChainConfig("sepolia", { abiFamilies }));
  config.pricing.feedRegistry = "0x47Fb2585D2C56Fe188D0E6ec628a38b74fCeeeDf";
  assert.throws(
    () =>
      validateChainConfig(config, abiFamilies, { expectedNetwork: "sepolia" }),
    /must not declare Chainlink configuration/
  );
});

test("rejects zero-address pricing configuration", () => {
  const abiFamilies = loadAbiFamilies();
  const stablecoin = clone(loadChainConfig("plasma-mainnet", { abiFamilies }));
  stablecoin.pricing.stablecoins[0] =
    "0x0000000000000000000000000000000000000000";
  assert.throws(
    () =>
      validateChainConfig(stablecoin, abiFamilies, {
        expectedNetwork: "plasma-mainnet"
      }),
    /must not be the zero address/
  );

  const directFeed = clone(loadChainConfig("mainnet", { abiFamilies }));
  directFeed.pricing.directFeeds[0].feed =
    "0x0000000000000000000000000000000000000000";
  assert.throws(
    () =>
      validateChainConfig(directFeed, abiFamilies, {
        expectedNetwork: "mainnet"
      }),
    /must not be the zero address/
  );
});

test("rejects mismatched KYC generations and incomplete ceremony evidence", () => {
  const families = loadAbiFamilies();
  const config = loadChainConfig("sepolia");
  const current = config.roleProviderFactories.find(f => f.deploymentTarget);
  const previous = current.registry;
  current.registry = config.anchors.historicalKycRegistries[0].address;
  assert.throws(() => validateChainConfig(config, families), /configured KYC registry/);
  current.registry = previous;
  delete config.provenance.kycSha256;
  assert.throws(() => validateChainConfig(config, families), /kycSha256/);
});
