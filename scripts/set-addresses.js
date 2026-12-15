const fs = require("fs");
const networks = require("../networks.json");
const path = require("path");
const networkId = process.argv[2];
if (!networks[networkId]) {
  throw Error(`No deployments for network: ${networkId}`);
}
// Plasma deployments use the same pre-force-buyback hooks ABI as mainnet.
const abiNetworkId = {
  "plasma-testnet": "mainnet",
  "plasma-mainnet": "mainnet",
}[networkId] ?? networkId;
let subgraphTemplateYamlName = 'subgraph.template.yaml';
if (networkId.toLowerCase().includes("plasma")) {
  subgraphTemplateYamlName = "plasma-subgraph.template.yaml";
}

function buildWrapperFactoryDataSource(network, contracts) {
  const factory = contracts.Wildcat4626WrapperFactory;
  if (!factory) return "";

  return `  - kind: ethereum
    name: Wildcat4626WrapperFactory
    network: ${network}
    source:
      address: "${factory.address}"
      abi: Wildcat4626WrapperFactory
      startBlock: ${factory.startBlock}
    mapping:
      kind: ethereum/events
      apiVersion: 0.0.7
      language: wasm/assemblyscript
      entities:
        - ArchController
        - Market
        - Token
        - Wildcat4626WrapperFactory
        - Wildcat4626Wrapper
        - Wildcat4626WrapperDeployed
        - WrapperMarketIndex
      abis:
        - name: Wildcat4626WrapperFactory
          file: ./abis/Wildcat4626WrapperFactory.json
        - name: IERC20
          file: ./abis/IERC20.json
      eventHandlers:
        - event: WrapperDeployed(indexed address,indexed address)
          handler: handleWrapperDeployed
      file: ./src/wildcat-4626-wrapper-factory.ts
`;
}

// Reuse the same ABI and mapping for each generation. Only the current pair
// uses the unprefixed names imported by the generated event bindings.
function buildKycDataSources(network, deployments) {
  const validAddress = value => /^0x(?!0{40}$)[0-9a-f]{40}$/i.test(value);
  if (
    !Array.isArray(deployments) ||
    deployments.filter(d => d && d.deploymentTarget === true).length !== 1
  ) {
    throw Error("Expected one KYC deployment target for " + network);
  }
  const template = fs.readFileSync(path.join(__dirname, "../kyc.template.yaml"), "utf8").trimEnd();
  const addresses = new Set();
  return deployments
    .map(({ registry, factory, initialAdministrator, deploymentTarget }) => {
      if (typeof deploymentTarget !== "boolean" || !validAddress(initialAdministrator)) {
        throw Error("Invalid KYC deployment metadata for " + network);
      }
      for (const source of [registry, factory]) {
        if (
          !source ||
          !validAddress(source.address) ||
          !/^0x(?!0{64}$)[0-9a-f]{64}$/i.test(source.deployTxHash) ||
          !Number.isSafeInteger(source.startBlock) ||
          source.startBlock <= 0 ||
          addresses.has(source.address.toLowerCase())
        ) {
          throw Error("Invalid or duplicate KYC source for " + network);
        }
        addresses.add(source.address.toLowerCase());
      }
      const values = {
        NetworkName: network,
        Prefix: deploymentTarget ? "" : "Legacy" + registry.startBlock,
        initialAdministrator,
        deploymentTarget,
        registryAddress: registry.address,
        registryStartBlock: registry.startBlock,
        registryTxHash: registry.deployTxHash,
        factoryAddress: factory.address,
        factoryStartBlock: factory.startBlock,
        factoryTxHash: factory.deployTxHash,
      };
      return template.replace(/{{(\w+)}}/g, (_, name) => {
        if (!Object.hasOwn(values, name)) throw Error("Unknown KYC placeholder " + name);
        return String(values[name]);
      });
    })
    .join("\n");
}

function setNetworkAddresses() {
  const { name: network, contracts, kyc } = networks[networkId];
  let subgraph = fs
    .readFileSync(path.join(__dirname, `../${subgraphTemplateYamlName}`), "utf8")
    .replace(new RegExp(`{{NetworkName}}`, "g"), network)
    .replace("{{KYCDataSources}}", buildKycDataSources(network, kyc))
    .replace(
      "{{Wildcat4626WrapperFactoryDataSource}}",
      buildWrapperFactoryDataSource(network, contracts)
    );
  let uncrashable = fs
    .readFileSync(
      path.join(__dirname, "../uncrashable-config.template.yaml"),
      "utf8"
    )
    .replace(new RegExp(`{{NetworkName}}`, "g"), network);
  for (const contract in contracts) {
    const { address, startBlock } = contracts[contract];
    subgraph = subgraph
      .replace(new RegExp(`{{${contract}Address}}`, "g"), address)
      .replace(new RegExp(`{{${contract}StartBlock}}`, "g"), startBlock);
    uncrashable = uncrashable
      .replace(new RegExp(`{{${contract}Address}}`, "g"), address)
      .replace(new RegExp(`{{${contract}StartBlock}}`, "g"), startBlock);
  }

  fs.writeFileSync(path.join(__dirname, "../subgraph.yaml"), subgraph);
  fs.writeFileSync(
    path.join(__dirname, "../uncrashable-config.yaml"),
    uncrashable
  );
}

function replaceNetworkAbis() {
  const networkAbisDir = path.join(
    __dirname,
    "../network-specific-abis",
    abiNetworkId
  );
  const abisDir = path.join(__dirname, "../abis");
  if (!fs.existsSync(networkAbisDir)) {
    throw new Error(`Network ${networkId} not found in network-specific-abis`);
  }
  const abiFiles = fs.readdirSync(networkAbisDir);

  for (const abiFile of abiFiles) {
    const abi = fs.readFileSync(path.join(networkAbisDir, abiFile), "utf8");
    const abiPath = path.join(abisDir, abiFile);
    fs.writeFileSync(abiPath, abi);
  }
}

function replaceRefsToForceBuyBacks() {
  const hooksFactoryPath = path.join(__dirname, "../src/hooks-factory.ts");
  let hooksFactory = fs.readFileSync(hooksFactoryPath, "utf8");
  if (networkId !== "sepolia") {
    hooksFactory = hooksFactory.replaceAll(
      "allowForceBuyBacks = hookedMarket.allowForceBuyBacks;",
      "allowForceBuyBacks = false;"
    );
  } else {
    hooksFactory = hooksFactory.replaceAll(
      "allowForceBuyBacks = false;",
      "allowForceBuyBacks = hookedMarket.allowForceBuyBacks;"
    );
  }
  fs.writeFileSync(hooksFactoryPath, hooksFactory);
}

setNetworkAddresses();
replaceNetworkAbis();
replaceRefsToForceBuyBacks();
