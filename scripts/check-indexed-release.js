#!/usr/bin/env node
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { configDigest, loadChainConfig } = require("./chain-config");

// Fixed address sets from the preceding releases and template commitments
// from the ceremony. See docs/V2_5_18_PROTOCOL_COMPATIBILITY.md.
const checkpoints = require("../config/checkpoints-v2.5.18.json");

function digest(rows) {
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

function templateDigest(registrations) {
  const rows = registrations.map(t => [
    t.templateAddress, t.initCodeHash, t.protocolFeeBips, t.feeRecipient,
    t.originationFeeAmount, t.originationFeeAsset?.id ?? "0x" + "0".repeat(40)
  ]);
  return digest(rows.sort((a, b) => a[0].localeCompare(b[0])));
}

const query = `query ReleaseCheck($block: Block_height!) {
  _meta { deployment block { number } hasIndexingErrors }
  indexerDeployment(id: "deployment") { chainId configDigest sanctionsSentinel wrappersEnabled }
  markets(first: 1000, block: $block, orderBy: id) {
    id version feeRecipient eventGeneration delinquencyFeeBips timeDelinquent isIncurringPenalties
  }
  hooksTemplates(first: 1000, block: $block) { id kind version invalidatesDetachedCredentials }
  hooksInstances(first: 1000, block: $block) { id kind version hooksTemplate { id } }
  falsePenalties: marketInterestAccrueds(first: 1, block: $block, where: {
    market_: {eventGeneration: LEGACY, delinquencyFeeBips: 0}, timeWithPenalties_gt: 0
  }) { id }
  previewDeposit: wildcat4626WrapperDeposit(
    id: "0x94a24794c0f91497a1997a42ab0d27362caada880fd4ba80622961aa13a8b9be-630", block: $block
  ) { shares principalBasisAmount marketTransfer { scaledAmount principalBasisAmount } }
  wildcat4626Wrappers(first: 1000, block: $block, orderBy: id) { id }
  roleProviderFactories(where: {kind: KYC_POLICY, deploymentTarget: true}, block: $block) {
    id deployedAtBlock registry { id deploymentTarget }
    providers { id policyHash }
  }
  kychooksFactoryApprovals(first: 1000, where: {allowed: true}) { factory { id } hooksFactory }
  hooksFactories(where: {deploymentTarget: true}) {
    id isRegistered sentinel abiFamily
    nukeProtectionApprovals { featureFactory approved }
    templateRegistrations {
      templateAddress initCodeHash protocolFeeBips isEnabled feeRecipient
      originationFeeAmount originationFeeAsset { id }
    }
  }
}`;

function checkHistory(network, data) {
  const ids = [data.markets, data.wildcat4626Wrappers].map(rows => rows.map(r => r.id).sort());
  assert.equal(digest(ids), checkpoints[network].history, "Historical market or wrapper IDs differ");
}

// All hooks at the fixed checkpoints are known stock templates. Later third-party
// registrations need not share these identities.
function checkMappings(config, data) {
  const checkpoint = checkpoints[config.network];
  const configured = new Map(config.hooksTemplates.map(t => [t.address.toLowerCase(), t]));
  assert.equal(data.hooksTemplates.length, checkpoint.hooksTemplates, "Historical template count");
  assert.equal(data.hooksInstances.length, checkpoint.hooksInstances, "Historical instance count");
  for (const template of data.hooksTemplates) {
    const expected = configured.get(template.id);
    assert.ok(expected, "Missing historical template configuration for " + template.id);
    assert.equal(template.kind, expected.kind, "Template kind " + template.id);
    assert.equal(template.version, expected.version, "Template version " + template.id);
    assert.equal(template.invalidatesDetachedCredentials, expected.invalidatesDetachedCredentials ?? false,
      "Template credential behavior " + template.id);
  }
  const templates = new Map(data.hooksTemplates.map(t => [t.id, t]));
  for (const instance of data.hooksInstances) {
    const template = templates.get(instance.hooksTemplate.id);
    assert.ok(template, "Missing template for " + instance.id);
    assert.equal(instance.kind, template.kind, "Instance kind " + instance.id);
    assert.equal(instance.version, template.version, "Instance version " + instance.id);
  }
  for (const market of data.markets) {
    if (market.version === "V1") {
      assert.match(market.feeRecipient, /^0x[0-9a-f]{40}$/i, "Fee recipient " + market.id);
    }
    if (market.eventGeneration === "LEGACY" && market.delinquencyFeeBips === 0) {
      assert.equal(market.timeDelinquent, 0, "Zero-fee clock " + market.id);
      assert.equal(market.isIncurringPenalties, false, "Zero-fee penalty flag " + market.id);
    }
  }
  assert.equal(data.falsePenalties.length, 0, "Zero-fee penalty time " + data.falsePenalties[0]?.id);
  if (config.network === "sepolia") {
    const deposit = data.previewDeposit;
    assert.ok(deposit?.marketTransfer, "Missing July preview wrapper transfer");
    assert.equal(deposit.shares, "1000000000000000000");
    assert.equal(deposit.marketTransfer.scaledAmount, deposit.shares);
    assert.equal(deposit.principalBasisAmount, "1000000095129366902");
    assert.equal(deposit.marketTransfer.principalBasisAmount, deposit.principalBasisAmount);
  }
}

function checkTargets(config, data, requireActivation) {
  const { roleProviderFactories, hooksFactories } = data;
  const current = config.roleProviderFactories.find(f => f.kind === "KYC_POLICY" && f.deploymentTarget);
  assert.equal(roleProviderFactories.length, 1, "Expected one current KYC policy factory");
  const [kyc] = roleProviderFactories;
  assert.equal(kyc.id, current.address.toLowerCase());
  assert.equal(kyc.deployedAtBlock, String(current.startBlock));
  assert.equal(kyc.registry.id, current.registry.toLowerCase());
  assert.equal(kyc.registry.deploymentTarget, true);
  assert.equal(kyc.providers.length, 5, "Unexpected policy count at release checkpoint");
  const policies = kyc.providers.map(p => [p.id, p.policyHash]).sort((a, b) => a[0].localeCompare(b[0]));
  assert.equal(digest(policies), checkpoints[config.network].policies, "Policy addresses or hashes differ");

  const targets = config.factories.filter(f => f.deploymentTarget);
  for (const factory of targets) {
    assert.ok(data.kychooksFactoryApprovals.some(a =>
      a.factory.id === kyc.id && a.hooksFactory === factory.address.toLowerCase()),
      "Missing KYC approval for " + factory.label);
  }
  if (!requireActivation && hooksFactories.every(f => !f.isRegistered)) return "awaiting activation";
  const wrapper = config.wrapperFactories.find(f => f.deploymentTarget).address.toLowerCase();
  assert.equal(hooksFactories.length, targets.length, "Missing hooks factory");
  for (const target of targets) {
    const factory = hooksFactories.find(f => f.id === target.address.toLowerCase());
    assert.ok(factory?.isRegistered, target.label + " is unregistered");
    assert.equal(factory.sentinel, config.anchors.sanctionsSentinel.address.toLowerCase());
    assert.equal(factory.abiFamily, target.abiFamily);
    assert.ok(factory.nukeProtectionApprovals.some(a => a.approved && a.featureFactory === wrapper),
      "Missing wrapper approval on " + target.label);
    const enabled = factory.templateRegistrations.filter(t => t.isEnabled);
    assert.equal(enabled.length, 3, "Expected three enabled templates on " + target.label);
    assert.equal(templateDigest(enabled), checkpoints[config.network].templates,
      "Template address, init code hash, recipient or fees differ on " + target.label);
  }
  return "activated";
}

async function main([network, url, flag, ...extra]) {
  if (!Object.hasOwn(checkpoints, network) || !url || extra.length || (flag && flag !== "--active")) {
    throw Error("Usage: yarn check:indexed <network> <query-url> [--active]");
  }
  const config = loadChainConfig(network);
  const { block: number } = checkpoints[network];
  const response = await fetch(url, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables: { block: { number } } }),
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw Error("GraphQL HTTP " + response.status);
  const { data, errors } = await response.json();
  if (errors?.length) throw Error(errors[0].message);
  assert.equal(data._meta.hasIndexingErrors, false, "Indexing errors reported");
  assert.ok(data._meta.block.number >= number, "Still indexing the checkpoint");
  const deployment = data.indexerDeployment;
  assert.equal(deployment?.chainId, String(config.chainId));
  assert.equal(deployment.configDigest, configDigest(config));
  assert.equal(deployment.sanctionsSentinel, config.anchors.sanctionsSentinel.address.toLowerCase());
  assert.equal(deployment.wrappersEnabled, true);
  checkHistory(network, data);
  checkMappings(config, data);
  const testnet = network === "sepolia" || network === "plasma-testnet";
  const status = checkTargets(config, data, testnet || flag === "--active");
  console.log(network, data._meta.deployment, "indexed through", data._meta.block.number,
    "history, mappings and KYC verified at", number, status);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { checkpoints, query, checkHistory, checkMappings, checkTargets, templateDigest };
