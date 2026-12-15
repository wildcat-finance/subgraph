// Read-only acceptance check for a freshly indexed deployment. Use Node 18+.
const assert = require("node:assert/strict");
const networks = require("../networks.json");

const query = `
  query KycDeployments {
    _meta { block { number } hasIndexingErrors }
    kycregistries {
      id deploymentTarget deployedAtBlock deployedAtTransaction
      events(first: 1, where: { kind: KeeperUpdated }, orderBy: blockNumber, orderDirection: asc) {
        transactionHash allowed
      }
    }
    roleProviderFactories(where: { kind: KYC_POLICY }) {
      id deploymentTarget deployedAtBlock deployedAtTransaction
      registry { id }
      events(first: 1, where: { kind: HooksFactoryUpdated }, orderBy: blockNumber, orderDirection: asc) {
        transactionHash hooksFactory enabled
      }
    }
  }
`;

function deployment(rows, source, target) {
  const id = source.address.toLowerCase();
  const row = rows.find(r => r.id === id);
  assert.ok(row, "Missing deployment " + id);
  assert.equal(row.deploymentTarget, target, "Wrong deployment target at " + id);
  assert.equal(Number(row.deployedAtBlock), source.startBlock, "Wrong start block at " + id);
  assert.equal(row.deployedAtTransaction, source.deployTxHash, "Wrong transaction at " + id);
  return row;
}

async function main() {
  const [, , network, endpoint] = process.argv;
  if (!Object.hasOwn(networks, network) || !endpoint) {
    throw Error("Usage: yarn check:kyc-index <network> <GraphQL URL>");
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("GraphQL HTTP " + response.status);
  const { data, errors } = await response.json();
  if (errors?.length) throw Error(errors.map(error => error.message).join("\n"));
  const { kyc, contracts } = networks[network];
  assert.equal(data._meta.hasIndexingErrors, false, "Indexing errors reported");
  assert.equal(data.kycregistries.length, kyc.length, "Unexpected registry count");
  assert.equal(data.roleProviderFactories.length, kyc.length, "Unexpected factory count");

  for (const { registry, factory, deploymentTarget } of kyc) {
    const r = deployment(data.kycregistries, registry, deploymentTarget);
    const f = deployment(data.roleProviderFactories, factory, deploymentTarget);
    assert.equal(f.registry.id, r.id, "Factory points to another registry");
    assert.equal(f.events[0]?.transactionHash, factory.deployTxHash, "Missing initial hooks approval");
    assert.equal(f.events[0].enabled, true);
    if (deploymentTarget) {
      // The earlier Sepolia registry was created without a keeper.
      assert.equal(r.events[0]?.transactionHash, registry.deployTxHash, "Missing initial keeper");
      assert.equal(r.events[0].allowed, true);
      assert.equal(f.events[0].hooksFactory, contracts.HooksFactory.address.toLowerCase());
    }
  }
  console.log(network, "verified", kyc.length, "KYC pairs at block", data._meta.block.number);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
