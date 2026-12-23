#!/usr/bin/env node
// Reconcile the rendered data sources against the protocol release evidence.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { checkpoints, templateDigest } = require("./check-indexed-release");
const { listNetworks } = require("./chain-config");
const { renderOutputs, hooksTemplateContextKey } = require("./generate-manifest");

function parseEvidence(data, digest, label) {
  assert.equal(createHash("sha256").update(data).digest("hex"), digest, label);
  return JSON.parse(data);
}

function verify(network, root) {
  const { config, manifest } = renderOutputs(network);
  const { provenance, anchors } = config;
  const dir = path.resolve(root, "deployments", network);
  const prefix = "v2-protocol/deployments/" + network + "/";
  assert.ok(provenance.source.startsWith(prefix), network);
  const [relative, entry] = provenance.source.slice(prefix.length).split("#");
  const file = path.resolve(dir, relative);
  assert.ok(file.startsWith(dir + path.sep), relative);
  if (entry) assert.equal(entry, "handoff.json");
  const data = entry ? execFileSync("unzip", ["-p", file, entry]) : fs.readFileSync(file);
  const handoff = parseEvidence(data, provenance.sha256, provenance.source);
  const kyc = parseEvidence(fs.readFileSync(path.join(dir, "kyc-v2.json")), provenance.kycSha256, network + " KYC");
  assert.equal(handoff.release, "v2.5.12");
  assert.equal(handoff.chainId, config.chainId);
  assert.equal(kyc.chainId, config.chainId);
  const addr = value => value.toLowerCase();
  assert.equal(addr(handoff.archController), addr(anchors.archController.address));

  function source(contract) {
    const matches = manifest.dataSources.filter(d => addr(d.source.address) === addr(contract.address));
    assert.equal(matches.length, 1, network + " " + contract.address);
    const [item] = matches;
    assert.equal(item.network, config.graphNetwork);
    assert.equal(item.source.startBlock, contract.startBlock ?? contract.blockNumber, item.name);
    return item;
  }

  const contracts = handoff.contracts;
  source(anchors.archController);
  for (const key of ["WildcatSanctionsSentinel", "WildcatBorrowerIdentityRegistry", "AccessListRoleProviderFactory"]) {
    source(contracts[key]);
  }
  assert.equal(addr(anchors.sanctionsSentinel.address), addr(contracts.WildcatSanctionsSentinel.address));
  const target = (items, condition = () => true) => items.find(f => f.deploymentTarget && condition(f));
  const wrapper = contracts.Wildcat4626WrapperFactory;
  assert.equal(addr(target(config.wrapperFactories).address), addr(wrapper.address));
  assert.equal(source(wrapper).context.moduleFactoryDeploymentTarget.data, "true");

  const expected = handoff.templates.map(t => ({
    templateAddress: addr(t.address),
    initCodeHash: addr(t.hash),
    protocolFeeBips: t.protocolFeeBips,
    feeRecipient: addr(t.feeRecipient),
    originationFeeAmount: String(t.originationFeeAmount),
    originationFeeAsset: { id: addr(t.originationFeeAsset) }
  }));
  assert.equal(templateDigest(expected), checkpoints[network].templates, network + " template commitment");
  const names = ["FixedTermHooks", "OpenTermHooks", "PeriodicTermHooks"];
  assert.deepEqual(handoff.templates.map(t => t.name).sort(), names);
  for (const [kind, key] of [["STANDARD", "HooksFactory"], ["REVOLVING", "HooksFactoryRevolving"]]) {
    const selected = target(config.factories, f => f.marketKind === kind);
    assert.equal(selected.abiFamily, "hooks-v2-5-units");
    assert.equal(addr(selected.address), addr(contracts[key].address));
    const { context } = source(contracts[key]);
    for (const { name, address } of handoff.templates) {
      assert.equal(addr(address), addr(contracts[name].address));
      assert.equal(context[hooksTemplateContextKey(address)].data, name + "|" + name.slice(0, -5) + "|invalidate");
    }
    if (contracts.SupersededPeriodicTermHooks) {
      assert.equal(context[hooksTemplateContextKey(contracts.SupersededPeriodicTermHooks.address)], undefined);
    }
  }

  for (const key of ["KYCRegistry", "KYCRoleProviderFactory"]) {
    const contract = kyc.contracts[key];
    const { context } = source(contract);
    const address = key === "KYCRegistry" ? handoff.kycRegistry : handoff.kycRoleProviderFactory;
    assert.equal(addr(address), addr(contract.address));
    assert.equal(context.deployTxHash.data, contract.transactionHash);
    assert.equal(addr(context.initialAdministrator.data), addr(kyc.administrator));
    assert.equal(context.deploymentTarget.data, "true");
    if (key === "KYCRoleProviderFactory") {
      assert.equal(addr(context.registry.data), addr(handoff.kycRegistry));
    }
  }
  console.log(network + " handoff, template selection and KYC sources verified");
}

if (process.argv.length !== 3) {
  console.error("Usage: node scripts/check-protocol-handoffs.js <v2-protocol-directory>");
  process.exit(1);
}
for (const network of listNetworks()) verify(network, process.argv[2]);
