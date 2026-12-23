const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const YAML = require("yaml");

const {
  MANIFEST_BASE_PATH,
  UNCRASHABLE_BASE_PATH,
  buildLegacyNetworks,
  buildManifest,
  buildV25CompileFixture,
  buildUncrashableConfig,
  hooksTemplateContextKey,
  renderOutputs
} = require("./generate-manifest");
const {
  loadAbiFamilies,
  loadAllChainConfigs,
  loadChainConfig
} = require("./chain-config");

function readYaml(filePath) {
  return YAML.parse(fs.readFileSync(filePath, "utf8"));
}

function sourceByName(manifest, name) {
  return manifest.dataSources.find(source => source.name === name);
}

function sourceByAddress(manifest, address) {
  return manifest.dataSources.find(
    source => source.source.address.toLowerCase() === address.toLowerCase()
  );
}

function abiPath(mapping, name) {
  return mapping.abis.find(abi => abi.name === name)?.file;
}

function hooksFactoryContextKey(address) {
  return `hooksFactory_${address.toLowerCase().slice(2)}`;
}

function contextData(source, address) {
  return source.context?.[hooksFactoryContextKey(address)]?.data;
}

function assertDeclaresEntities(mapping, expectedEntities) {
  for (const entity of expectedEntities) {
    assert.ok(
      mapping.entities.includes(entity),
      `${mapping.file} must declare writes to ${entity}`
    );
  }
}

test("renders every configured network deterministically without placeholders", () => {
  const { configs } = loadAllChainConfigs();
  for (const config of configs) {
    const first = renderOutputs(config.network);
    const second = renderOutputs(config.network);
    assert.deepEqual([...first.files], [...second.files]);

    for (const content of first.files.values()) {
      assert.doesNotMatch(content, /\{\{/);
    }
    assert.ok(
      first.manifest.dataSources.every(
        source => source.network === config.graphNetwork
      )
    );
    assert.ok(
      first.manifest.templates.every(
        template => template.network === config.graphNetwork
      )
    );
  }
});

test("legacy factories retain their original hooks identities across target rotations", () => {
  const historical = {
    mainnet: {
      "0x4c62b4844c8371f321541e8d564a4b3896cecec7": "OpenTerm",
      "0x731c775385d0efb2cac61074ba2d885d343a09cd": "FixedTerm",
      "0x7e49caba6fb53cdc70cd98829731a2b8d76dfc36": "FixedTerm"
    },
    "plasma-mainnet": {
      "0x40217f6e5891c8f1524744c0747e07d316a0c798": "OpenTerm",
      "0x59010b706959c15977304c2553f3f4c697a73018": "FixedTerm"
    },
    "plasma-testnet": {
      "0x2161b562f169686f01458e3c068697e274194a5e": "FixedTerm",
      "0xc42ddc7c2f7648c1a17f40e14cdd02a5db8e3279": "OpenTerm"
    }
  };
  for (const [network, templates] of Object.entries(historical)) {
    const { config, manifest } = renderOutputs(network);
    const factory = config.factories.find(f => f.generation === "v2" && f.indexed);
    const source = sourceByAddress(manifest, factory.address);
    for (const [address, kind] of Object.entries(templates)) {
      assert.equal(source.context[hooksTemplateContextKey(address)]?.data,
        kind + "Hooks|" + kind, network + " " + address);
    }
  }
});

test("wrapper factories declare their own price feed ABIs for WrapperDeployed", () => {
  const { configs } = loadAllChainConfigs();
  for (const { network, wrapperFactories } of configs) {
    const { manifest } = renderOutputs(network);
    const factories = wrapperFactories.filter(factory => factory.indexed);
    if (network === "mainnet") {
      // The original factory hit feed discovery at block 24780066.
      assert.ok(factories.some(factory => factory.label === "wrapper-v1"));
      assert.ok(factories.some(factory => factory.deploymentTarget));
    }
    for (const { address, label } of factories) {
      const source = sourceByAddress(manifest, address);
      assert.ok(source, `${network} ${label}`);
      for (const abi of ["ChainlinkFeedRegistry", "ChainlinkAggregator"]) {
        assert.equal(
          abiPath(source.mapping, abi),
          `./abis/${abi}.json`,
          `${network} ${label} ${abi}`
        );
      }
    }
  }
});

test("legacy reserve ratio handlers can refresh revolving market snapshots", () => {
  const { manifest } = renderOutputs("sepolia");
  const hooks = manifest.templates.find(t => t.name === "CombinedHooks");
  assert.equal(
    abiPath(hooks.mapping, "IWildcatMarketRevolving"),
    "./abis/IWildcatMarketRevolving.json"
  );
});

test("renders Sepolia historical factories, canonical aliases, mappings, and ABI family", () => {
  const { manifest } = renderOutputs("sepolia");
  assert.deepEqual(
    manifest.dataSources.map(source => source.name),
    [
      "WildcatMarketCollateralFactory",
      "Wildcat4626WrapperFactoryV1",
      "Wildcat4626WrapperFactoryV2_5Preview20260727",
      "Wildcat4626WrapperFactoryV2_5",
      "Wildcat4626WrapperFactoryV2_5_3",
      "Wildcat4626WrapperFactoryV2_5_4",
      "Wildcat4626WrapperFactoryV2_5_7",
      "Wildcat4626WrapperFactoryV2_5_9",
      "Wildcat4626WrapperFactoryV2_5_10",
      "Wildcat4626WrapperFactory",
      "HooksFactoryStandardV2_5_12",
      "HooksFactory",
      "HooksFactoryStandardV2_1",
      "HooksFactoryRevolvingPreview20260424",
      "HooksFactoryStandardV2_5Preview20260727",
      "HooksFactoryRevolvingV2_5Preview20260727",
      "HooksFactoryStandardV2_5",
      "HooksFactoryRevolvingV2_5",
      "HooksFactoryStandardV2_5_3",
      "HooksFactoryRevolvingV2_5_3",
      "HooksFactoryStandardV2_5_4",
      "HooksFactoryStandardV2_5_7",
      "HooksFactoryRevolvingV2_5_7",
      "HooksFactoryStandardV2_5_9",
      "HooksFactoryStandardV2_5_10",
      "HooksFactoryRevolvingV2_5_10",
      "HooksFactoryRevolving",
      "WildcatBorrowerIdentityRegistryV2_5",
      "WildcatBorrowerIdentityRegistryV2_5_12",
      "AccessListRoleProviderFactoryV2_5",
      "AccessListRoleProviderFactoryV2_5_5",
      "KYCRoleProviderFactoryV2_5_10",
      "KYCRoleProviderFactory",
      "AccessListRoleProviderFactoryV2_5_12",
      "KYCRoleProvider",
      "KYCRegistry",
      "KYCRegistryAt12236617",
      "WildcatArchController",
      "WildcatSanctionsSentinel",
      "WildcatSanctionsSentinelAt4796511"
    ]
  );
  const legacyTypeAnchor = sourceByName(manifest, "HooksFactory");
  const standardFactory = sourceByName(
    manifest,
    "HooksFactoryStandardV2_5_12"
  );
  const revolvingFactory = sourceByName(manifest, "HooksFactoryRevolving");
  assert.equal(
    legacyTypeAnchor.mapping.file,
    "./src/hooks-factory.ts"
  );
  assert.equal(
    sourceByName(manifest, "HooksFactoryRevolvingPreview20260424").mapping
      .file,
    "./src/hooks-factory-revolving.ts"
  );
  assert.equal(standardFactory.mapping.file, "./src/hooks-factory-v2-5.ts");
  assert.equal(revolvingFactory.mapping.file, "./src/hooks-factory-v2-5.ts");
  assert.equal(
    abiPath(legacyTypeAnchor.mapping, "PeriodicTermHooks"),
    "./abis/hooked-market/PeriodicTermHooks.json"
  );
  assert.equal(
    abiPath(legacyTypeAnchor.mapping, "FixedTermHooksBase"),
    "./abis/hooked-market/base/FixedTermHooks.json"
  );
  assert.equal(
    abiPath(legacyTypeAnchor.mapping, "FixedTermHooksForceBuyBack"),
    "./abis/hooked-market/force-buyback/FixedTermHooks.json"
  );
  assert.equal(
    abiPath(standardFactory.mapping, "HooksFactory"),
    "./abis/v2.5.12/HooksFactory.json"
  );
  assert.equal(
    contextData(standardFactory, standardFactory.source.address),
    "STANDARD|v2.5.12|hooks-v2-5-units|V2_5|BASE|12394636|true|true|ACTIVE|standard-v2.5.12|0xC003f20F2642c76B81e5e1620c6D8cdEE826408f"
  );
  assert.deepEqual(
    Object.keys(standardFactory.context).filter(key =>
      key.startsWith("hooksFactory_")
    ),
    [hooksFactoryContextKey(standardFactory.source.address)]
  );
  assert.equal(
    standardFactory.context[
      hooksTemplateContextKey("0x4aC04D306F3D2352998Ce48E2e8D357213683415")
    ].data,
    "OpenTermHooks|OpenTerm"
  );
  assert.equal(
    Object.keys(standardFactory.context).filter(key =>
      key.startsWith("hooksTemplate_")
    ).length,
    34
  );
  assert.equal(standardFactory.context.pricingMode.data, "SYNTHETIC_TESTNET");
  assert.match(
    standardFactory.context.pricingSyntheticPrices.data,
    /ZRX=0\.10=false/
  );
  assert.equal(
    standardFactory.context.deploymentArchController.data,
    "0xC003f20F2642c76B81e5e1620c6D8cdEE826408f"
  );
  assert.equal(
    Object.keys(
      sourceByName(manifest, "WildcatArchController").context
    ).filter(key => key.startsWith("hooksFactory_")).length,
    25
  );
  assert.equal(
    sourceByName(manifest, "HooksFactoryRevolving_20260419_233246"),
    undefined
  );
  const wrapperFactory = sourceByName(manifest, "Wildcat4626WrapperFactory");
  assert.equal(
    wrapperFactory.source.address,
    "0xA3E98501daF81CA7E900219aF260eF9370c9bc91"
  );
  assert.equal(wrapperFactory.source.startBlock, 12394632);
  assert.equal(
    wrapperFactory.context.moduleFactoryLabel.data,
    "wrapper-v2.5.12"
  );
  assert.equal(
    wrapperFactory.context.moduleFactoryGeneration.data,
    "v2.5.12"
  );
  assert.equal(wrapperFactory.context.moduleFactoryIndexed.data, "true");
  assert.equal(
    wrapperFactory.context.moduleFactoryDeploymentTarget.data,
    "true"
  );
  assert.equal(wrapperFactory.context.moduleFactoryLifecycle.data, "ACTIVE");
  const legacyWrapperFactory = sourceByName(
    manifest,
    "Wildcat4626WrapperFactoryV1"
  );
  assert.equal(
    legacyWrapperFactory.source.address,
    "0x0566Fe57682164af689f1440cb3BCEedEe3bf843"
  );
  assert.equal(
    legacyWrapperFactory.context.moduleFactoryDeploymentTarget.data,
    "false"
  );
  const previewWrapperFactory = sourceByName(
    manifest,
    "Wildcat4626WrapperFactoryV2_5Preview20260727"
  );
  assert.equal(
    previewWrapperFactory.source.address,
    "0x8a77449eaBB1522983cd700f002b5b191463378e"
  );
  assert.equal(
    previewWrapperFactory.context.moduleFactoryDeploymentTarget.data,
    "false"
  );
  const previousWrapperFactory = sourceByName(
    manifest,
    "Wildcat4626WrapperFactoryV2_5"
  );
  assert.equal(
    previousWrapperFactory.source.address,
    "0x6B1DD93453584346C530A1646e98aB306fD6D37C"
  );
  assert.equal(
    previousWrapperFactory.context.moduleFactoryDeploymentTarget.data,
    "false"
  );
  const borrowerIdentityRegistry = sourceByName(
    manifest,
    "WildcatBorrowerIdentityRegistryV2_5"
  );
  assert.equal(
    borrowerIdentityRegistry.source.address,
    "0xc2cF90781595203D1e75c28246b306C95d4b8b21"
  );
  assert.equal(borrowerIdentityRegistry.source.startBlock, 11559126);
  const accessListFactory = sourceByName(
    manifest,
    "AccessListRoleProviderFactoryV2_5"
  );
  assert.equal(
    accessListFactory.source.address,
    "0x92995EA2ba572E4Cb8bB41E30f813BeB77FD4974"
  );
  assert.equal(accessListFactory.source.startBlock, 11559128);
  const currentAccessListFactory = sourceByName(
    manifest,
    "AccessListRoleProviderFactoryV2_5_5"
  );
  assert.equal(
    currentAccessListFactory.source.address,
    "0xE6D5bDd5011568C46fAf257cf426Ea822bC4255F"
  );
  assert.equal(currentAccessListFactory.source.startBlock, 11831240);
  assert.equal(
    currentAccessListFactory.mapping.file,
    accessListFactory.mapping.file
  );
  const wrapperTemplate = manifest.templates.find(
    template => template.name === "Wildcat4626Wrapper"
  );
  assert.equal(wrapperTemplate.mapping.file, "./src/wildcat-4626-wrapper.ts");
  assert.deepEqual(
    wrapperTemplate.mapping.eventHandlers.map(handler => handler.handler),
    ["handleDeposit", "handleTokensSwept", "handleTransfer", "handleWithdraw"]
  );
  assertDeclaresEntities(wrapperTemplate.mapping, [
    "Wildcat4626WrapperAccount",
    "Wildcat4626WrapperTransactionCursor",
    "Transfer"
  ]);

  const collateralFactory = sourceByName(
    manifest,
    "WildcatMarketCollateralFactory"
  );
  assert.equal(
    collateralFactory.context.moduleFactoryLabel.data,
    "collateral-v1"
  );
  assert.equal(collateralFactory.context.moduleFactoryGeneration.data, "v1");

  assertDeclaresEntities(standardFactory.mapping, [
    "Borrower",
    "MarketEvent",
    "MarketEventCursor",
    "MarketSnapshot"
  ]);
  assertDeclaresEntities(
    sourceByName(manifest, "WildcatArchController").mapping,
    ["Borrower", "IndexerDeployment", "MarketEvent", "MarketEventCursor"]
  );
  assertDeclaresEntities(
    manifest.templates.find(template => template.name === "WildcatMarket")
      .mapping,
    [
      "LenderAccountSnapshot",
      "MarketEvent",
      "MarketEventCursor",
      "MarketSnapshot",
      "TokenDailyPrice"
    ]
  );
  assertDeclaresEntities(
    manifest.templates.find(template => template.name === "CombinedHooks")
      .mapping,
    ["HooksNameUpdated", "MarketEvent", "MarketEventCursor", "MarketSnapshot"]
  );
});

test("wires repayment and commitment events for both factory kinds and retains the old state decoder", () => {
  const { manifest } = renderOutputs("sepolia");
  for (const source of manifest.dataSources.filter(source => source.mapping.file === "./src/hooks-factory-v2-5.ts")) {
    const events = source.mapping.eventHandlers.map(({ event }) => event);
    assert.ok(events.includes("MarketRepaymentTerms(indexed address,uint256,uint256)"));
    assert.ok(events.includes("HooksTemplateInitCodeHashRecorded(indexed address,bytes32)"));
    assert.ok(events.includes("NukeProtectionFactoryApproval(indexed address,bool)"));
    assert.ok(events.includes("NukeProtectionRequested(indexed address,indexed address,indexed address)"));
  }
  const market = manifest.templates.find(({ name }) => name === "WildcatMarketV2_5");
  assert.equal(abiPath(market.mapping, "WildcatMarketLegacyState"), "./abis/v2.5/WildcatMarketLegacyState.json");
  const events = market.mapping.eventHandlers.map(({ event }) => event);
  assert.ok(events.includes("RepaymentDateReached(uint256)"));
  assert.ok(events.includes("DefaultRecorded(uint256)"));
  assert.ok(events.includes("NukeProtectionRegistered(indexed address)"));
});

test("indexes KYC from its deployment block", () => {
  const { manifest } = renderOutputs("sepolia");
  const source = sourceByName(manifest, "KYCRoleProvider");
  assert.equal(source.source.address, "0x231ee08A700DdAe6FeD989D797BCa1e18f198aA8");
  assert.equal(source.source.startBlock, 12170140);
  assert.equal(source.context.initialAdministrator.data, "0xCa7007a75296b532Ce1606d9e130eAa849800Ca7");
  assert.deepEqual(source.mapping.blockHandlers, [{ handler: "handleDeployment", filter: { kind: "once" } }]);
  const accessList = manifest.templates.find(template => template.name === "AccessListRoleProvider");
  assert.deepEqual(
    source.mapping.eventHandlers.map(handler => handler.event).sort(),
    accessList.mapping.eventHandlers.map(handler => handler.event).sort()
  );
  assert.equal(sourceByName(renderOutputs("mainnet").manifest, "KYCRoleProvider"), undefined);
});

test("replays all KYC registry and policy factory generations from deployment", () => {
  for (const network of ["mainnet", "plasma-mainnet", "plasma-testnet", "sepolia"]) {
    const { config, manifest } = renderOutputs(network);
    const pairs = config.roleProviderFactories.filter(f => f.kind === "KYC_POLICY");
    assert.equal(pairs.length, network === "sepolia" ? 2 : 1);
    for (const pair of pairs) {
      const registry = sourceByAddress(manifest, pair.registry);
      const factory = sourceByAddress(manifest, pair.address);
      assert.equal(factory.context.registry.data, registry.source.address);
      for (const source of [registry, factory]) {
        const abi = require(`../abis/v2.5/${source.source.abi}.json`);
        const events = abi.filter(entry => entry.type === "event").map(entry => entry.name).sort();
        assert.deepEqual(source.mapping.eventHandlers.map(item => item.event.split("(")[0]).sort(), events);
        assert.deepEqual(source.mapping.blockHandlers, [{ handler: "handleDeployment", filter: { kind: "once" } }]);
        assert.equal(source.context.initialAdministrator.data, "0xCa7007a75296b532Ce1606d9e130eAa849800Ca7");
        assert.equal(source.context.deploymentTarget.data, String(pair.deploymentTarget));
        assert.match(source.context.deployTxHash.data, /^0x[0-9a-f]{64}$/);
        if (pair.deploymentTarget) {
          assert.deepEqual(buildLegacyNetworks([config])[network].contracts[source.name], {
            address: source.source.address, startBlock: source.source.startBlock
          });
        }
      }
    }
  }
  const { manifest } = renderOutputs("sepolia");
  const factory = sourceByName(manifest, "KYCRoleProviderFactory");
  assert.equal(sourceByName(manifest, "KYCRegistry").source.startBlock, 12345448);
  assert.equal(factory.source.startBlock, 12345449);
  const prior = sourceByName(manifest, "KYCRegistryAt12236617");
  assert.equal(prior.source.address, "0x14CF89a3AB6D624236fc10B6c8148e5a845861D2");
  assert.equal(prior.context.deployTxHash.data, "0x65d5576514bc934f091ffe31bdb03c4fe5ae482d76a2f305ad292f3d047c7530");
  assert.equal(sourceByName(manifest, "KYCRoleProviderFactoryV2_5_10").source.startBlock, 12236619);
  const legacy = sourceByName(manifest, "KYCRoleProvider");
  assert.equal(abiPath(legacy.mapping, "KYCRoleProvider"), "./abis/v2.5.9/KYCRoleProvider.json");
  assert.ok(factory.mapping.eventHandlers.some(item => item.event ===
    "RoleProviderDeployed(indexed address,indexed bytes32,string,(uint16,uint256,uint256)[])"));
  const standard = sourceByAddress(manifest, "0xdE957747C5B2a6831C947ec0fB33031b09f9c1EA");
  assert.equal(standard.context[hooksTemplateContextKey("0x9a7Cb17d6F8bb6C1782d1263D1C0b86d89C6a522")].data,
    "OpenTermHooks|OpenTerm|invalidate");
});

test("feature flags remove unsupported Plasma sources without changing the core schema surface", () => {
  const mainnet = renderOutputs("mainnet").manifest;
  const plasma = renderOutputs("plasma-mainnet").manifest;

  assert.ok(sourceByName(plasma, "Wildcat4626WrapperFactory"));
  assert.equal(sourceByName(plasma, "WildcatMarketCollateralFactory"), undefined);
  assert.deepEqual(
    plasma.templates.map(template => template.name),
    mainnet.templates.map(template => template.name)
      .filter(name => name !== "SimpleMarketCollateralMultiParty")
  );
  assert.deepEqual(plasma.schema, mainnet.schema);
});

test("legacy networks projection retains all inventory entries but aliases only canonical factories", () => {
  const { configs } = loadAllChainConfigs();
  const networks = buildLegacyNetworks(configs);
  const sepolia = networks.sepolia;

  assert.equal(sepolia.hooksFactories.length, 25);
  assert.equal(
    sepolia.hooksFactories.filter(factory => factory.indexed).length,
    17
  );
  assert.equal(
    sepolia.contracts.HooksFactory.address,
    "0x390a76B321cC037762f2767D5596CB0967243D42"
  );
  assert.equal(
    sepolia.contracts.HooksFactoryRevolving.address,
    "0xcd51758B17B37ec667dc204E4Ad572AA47a97100"
  );
  assert.equal(
    sepolia.contracts.Wildcat4626WrapperFactory.address,
    "0xA3E98501daF81CA7E900219aF260eF9370c9bc91"
  );
  assert.equal(
    sepolia.hooksFactories.find(
      factory => factory.address === sepolia.contracts.HooksFactory.address
    ).name,
    "HooksFactory"
  );
  assert.equal(
    sepolia.hooksFactories.find(
      factory =>
        factory.address === sepolia.contracts.HooksFactoryRevolving.address
    ).name,
    "HooksFactoryRevolving"
  );
});

test("deployment-target changes do not alter current compatibility aliases", () => {
  const abiFamilies = loadAbiFamilies();
  const base = readYaml(MANIFEST_BASE_PATH);
  const config = loadChainConfig("sepolia", { abiFamilies });
  const modified = JSON.parse(JSON.stringify(config));
  modified.factories.find(
    factory => factory.label === "standard-v2.5.12"
  ).deploymentTarget = false;
  modified.factories.find(
    factory => factory.label === "standard-v2"
  ).deploymentTarget = true;

  const manifest = buildManifest(modified, abiFamilies, base);
  assert.equal(
    sourceByName(manifest, "HooksFactoryStandardV2_5_12").source.address,
    config.factories.find(factory => factory.label === "standard-v2.5.12")
      .address
  );
  const standardTarget = modified.factories.find(
    factory => factory.label === "standard-v2"
  );
  assert.match(
    contextData(
      sourceByAddress(manifest, standardTarget.address),
      standardTarget.address
    ),
    /\|true\|true\|ACTIVE\|standard-v2\|/
  );
});

test("supports mixed hooked-market ABI adapters when core dynamic ABIs match", () => {
  const abiFamilies = loadAbiFamilies();
  const base = readYaml(MANIFEST_BASE_PATH);
  const config = loadChainConfig("sepolia", { abiFamilies });
  const modified = JSON.parse(JSON.stringify(config));
  modified.factories[0].abiFamily = "hooks-sepolia-current";

  const manifest = buildManifest(modified, abiFamilies, base);
  const source = sourceByAddress(manifest, modified.factories[0].address);
  assert.match(
    contextData(source, modified.factories[0].address),
    /\|hooks-sepolia-current\|LEGACY\|BASE\|/
  );
});

test("selects the hard-cut mappings from the deployment ABI family", () => {
  const abiFamilies = loadAbiFamilies();
  const base = readYaml(MANIFEST_BASE_PATH);
  const config = loadChainConfig("sepolia", { abiFamilies });
  const modified = JSON.parse(JSON.stringify(config));
  const standard = modified.factories.find(
    factory => factory.label === "standard-v2.5.10"
  );
  const revolving = modified.factories.find(
    factory => factory.label === "revolving-v2.5.10"
  );
  standard.abiFamily = "hooks-v2-5";
  revolving.abiFamily = "hooks-v2-5";

  const manifest = buildManifest(modified, abiFamilies, base);
  const legacyTypeAnchor = sourceByName(manifest, "HooksFactory");
  const standardSource = sourceByName(manifest, "HooksFactoryStandardV2_5_10");
  const revolvingSource = sourceByName(manifest, "HooksFactoryRevolvingV2_5_10");
  assert.equal(legacyTypeAnchor.mapping.file, "./src/hooks-factory.ts");
  assert.equal(
    abiPath(legacyTypeAnchor.mapping, "HooksFactory"),
    "./abis/HooksFactory.json"
  );
  assert.equal(standardSource.mapping.file, "./src/hooks-factory-v2-5.ts");
  assert.equal(revolvingSource.mapping.file, "./src/hooks-factory-v2-5.ts");
  assert.equal(
    abiPath(standardSource.mapping, "HooksFactory"),
    "./abis/v2.5/HooksFactory.json"
  );
  assert.match(
    contextData(standardSource, standard.address),
    /\|hooks-v2-5\|V2_5\|BASE\|/
  );
  assert.ok(
    !standardSource.mapping.eventHandlers.some(({ event }) =>
      event.startsWith("RevolvingMarketDeployed")
    )
  );
  assert.ok(
    revolvingSource.mapping.eventHandlers.some(
      ({ event }) =>
        event === "RevolvingMarketDeployed(indexed address,uint256)"
    )
  );
  assertDeclaresEntities(standardSource.mapping, [
    "BorrowerIdentityRegistry",
    "BorrowerAccount",
    "HooksInstanceRoleProviderSnapshot",
    "MarketDeploymentConfig",
    "MarketHooksData",
    "PendingMarketDeployment",
    "RevolvingMarketDeployment"
  ]);
  assertDeclaresEntities(
    manifest.templates.find(template => template.name === "WildcatMarketV2_5")
      .mapping,
    ["MarketBorrowerChange", "MarketWrapperRegistration", "DrawnAmountUpdate"]
  );
  assertDeclaresEntities(
    manifest.templates.find(template => template.name === "CombinedHooksV2_5")
      .mapping,
    ["HookAdministratorChange", "RoleProviderInstance"]
  );
  assertDeclaresEntities(
    manifest.templates.find(
      template => template.name === "AccessListRoleProvider"
    ).mapping,
    ["RoleProviderAdministratorChange"]
  );
});

test("compiles every known v2.5 role-provider factory and mutable provider", () => {
  const manifest = buildV25CompileFixture();
  const expectedFactories = [
    [
      "AccessListRoleProviderFactoryV2_5Fixture",
      "./src/access-list-role-provider-factory.ts"
    ],
    [
      "MerkleRoleProviderFactoryV2_5Fixture",
      "./src/role-provider-factories.ts"
    ],
    ["ERC20RoleProviderFactoryV2_5Fixture", "./src/role-provider-factories.ts"],
    [
      "ERC4626AssetsRoleProviderFactoryV2_5Fixture",
      "./src/role-provider-factories.ts"
    ],
    [
      "ERC721RoleProviderFactoryV2_5Fixture",
      "./src/role-provider-factories.ts"
    ],
    [
      "ERC1155RoleProviderFactoryV2_5Fixture",
      "./src/role-provider-factories.ts"
    ]
  ];
  for (const [name, mappingFile] of expectedFactories) {
    const source = sourceByName(manifest, name);
    assert.ok(source, `${name} is missing`);
    assert.equal(source.mapping.file, mappingFile);
    assertDeclaresEntities(source.mapping, [
      "RoleProviderFactory",
      "RoleProviderInstance"
    ]);
  }

  const merkleTemplate = manifest.templates.find(
    template => template.name === "MerkleRoleProvider"
  );
  assert.ok(merkleTemplate);
  assertDeclaresEntities(merkleTemplate.mapping, [
    "RoleProviderAdministratorChange",
    "RoleProviderRootChange"
  ]);
});

test("keeps a HooksFactory type anchor on a v2.5-only chain", () => {
  const abiFamilies = loadAbiFamilies();
  const base = readYaml(MANIFEST_BASE_PATH);
  const config = loadChainConfig("sepolia", { abiFamilies });
  const modified = JSON.parse(JSON.stringify(config));
  for (const factory of modified.factories) {
    factory.indexed =
      factory.label === "standard-v2.5.12" ||
      factory.label === "revolving-v2.5.12";
  }
  const standard = modified.factories.find(
    factory => factory.label === "standard-v2.5.12"
  );
  const revolving = modified.factories.find(
    factory => factory.label === "revolving-v2.5.12"
  );
  standard.abiFamily = "hooks-v2-5";
  revolving.abiFamily = "hooks-v2-5";

  const manifest = buildManifest(modified, abiFamilies, base);
  const standardSource = sourceByName(manifest, "HooksFactory");
  assert.equal(standardSource.mapping.file, "./src/hooks-factory-v2-5.ts");
  assert.equal(
    abiPath(standardSource.mapping, "HooksFactory"),
    "./abis/v2.5/HooksFactory.json"
  );
  assert.equal(
    abiPath(
      manifest.templates.find(template => template.name === "WildcatMarket")
        .mapping,
      "WildcatMarket"
    ),
    "./abis/WildcatMarket.json"
  );
});

test("renders the uncrashable network selection structurally", () => {
  const config = loadChainConfig("plasma-testnet");
  const generated = buildUncrashableConfig(
    config,
    readYaml(UNCRASHABLE_BASE_PATH)
  );
  assert.deepEqual(generated.networkConfig.entityIdPrefixes[0].networks, [
    "plasma-testnet"
  ]);
});

test("selects event topics per factory and keeps both sentinel addresses on every chain", () => {
  for (const { network } of loadAllChainConfigs().configs) {
    const { config, manifest } = renderOutputs(network);
    for (const anchor of [config.anchors.sanctionsSentinel, ...config.anchors.historicalSanctionsSentinels]) {
      const sentinel = sourceByAddress(manifest, anchor.address);
      assert.equal(sentinel.source.startBlock, anchor.startBlock);
      assert.equal(sentinel.mapping.file, "./src/wildcat-sanctions-sentinel.ts");
    }
    for (const factory of config.factories.filter(f => f.indexed && f.abiFamily.startsWith("hooks-v2-5"))) {
      const { mapping } = sourceByAddress(manifest, factory.address);
      const units = factory.generation === "v2.5.12";
      const width = units ? "uint16" : "uint256";
      const abiDir = units ? "v2.5.12" : "v2.5";
      assert.equal(abiPath(mapping, "HooksFactory"), `./abis/${abiDir}/HooksFactory.json`);
      const events = mapping.eventHandlers.map(item => item.event);
      assert.ok(events.some(event => event.startsWith(`MarketDeploymentConfig(indexed address,uint256,${width},`)));
      assert.equal(events.includes(`RevolvingMarketDeployed(indexed address,${width})`), factory.marketKind === "REVOLVING");
    }
    for (const [name, expected] of [
      ["CombinedHooksV2_5", "AnnualInterestBipsReductionProposed"],
      ["CombinedHooksV2_5Units", "AnnualInterestUnitsReductionProposed"],
      ["WildcatMarketV2_5", "AnnualInterestAndReserveRatioBipsUpdated"],
      ["WildcatMarketV2_5Units", "AnnualInterestUnitsAndReserveRatioBipsUpdated"]
    ]) {
      const { mapping } = manifest.templates.find(t => t.name === name);
      assert.deepEqual(mapping.eventHandlers.filter(h => h.event.startsWith("AnnualInterest") &&
        !/Executed|Cancelled/.test(h.event)).map(h => h.handler), ["handle" + expected]);
    }
  }
});
