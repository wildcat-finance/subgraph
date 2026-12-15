const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");
const { Interface } = require("@ethersproject/abi");
const networks = require("../networks.json");

// Pinned to the creation receipts, including the Sepolia registry that emitted
// nothing in its constructor. Both Plasma networks use the same addresses.
const blocks = {
  mainnet: [[26638501, 26638503]],
  "plasma-mainnet": [[40393631, 40393635]],
  "plasma-testnet": [[41531011, 41531014]],
  sepolia: [
    [12345448, 12345449],
    [12236617, 12236619],
  ],
};

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kyc-manifest-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of [
    "scripts/set-addresses.js",
    "networks.json",
    "subgraph.template.yaml",
    "plasma-subgraph.template.yaml",
    "uncrashable-config.template.yaml",
    "kyc.template.yaml",
    "network-specific-abis",
    "abis",
    "src/hooks-factory.ts",
  ]) {
    fs.cpSync(path.resolve(__dirname, "..", name), path.join(dir, name), { recursive: true });
  }
  return dir;
}

function generate(dir, network) {
  execFileSync(process.execPath, ["scripts/set-addresses.js", network], {
    cwd: dir,
    stdio: "pipe",
  });
  return fs.readFileSync(path.join(dir, "subgraph.yaml"), "utf8");
}

function checkHandlers(source, abi) {
  const { events } = new Interface(require("../abis/" + abi + ".json"));
  const expected = Object.values(events).map(({ name, inputs }) => {
    const args = inputs.map(p => (p.indexed ? "indexed " : "") + p.format()).join(",");
    return name + "(" + args + ") => handle" + name;
  });
  const actual = [...source.matchAll(/- event: (.+)\n +handler: (\w+)/g)].map(
    ([, event, handler]) => event + " => " + handler
  );
  assert.deepEqual(actual.sort(), expected.sort());
}

test("network switches preserve both generations, exact start blocks and event signatures", t => {
  const dir = fixture(t);
  for (const network of ["sepolia", "plasma-mainnet", "mainnet", "plasma-testnet", "sepolia"]) {
    const manifest = generate(dir, network);
    assert.doesNotMatch(manifest, /{{/);
    const sources = manifest
      .split(/\n(?=  - kind: ethereum\n)/)
      .filter(s => /^      abi: (KYCRegistry|KYCRoleProviderFactory)$/m.test(s));
    assert.equal(sources.length, blocks[network].length * 2);
    const names = new Set();
    for (const [i, pair] of networks[network].kyc.entries()) {
      const { registry, factory } = pair;
      assert.deepEqual([registry.startBlock, factory.startBlock], blocks[network][i]);
      assert.equal(pair.deploymentTarget, i === 0);
      for (const [abi, config] of [
        ["KYCRegistry", registry],
        ["KYCRoleProviderFactory", factory],
      ]) {
        const source = sources.find(s => s.includes('address: "' + config.address + '"'));
        assert.ok(source, network + " " + config.address);
        const name = source.match(/^    name: (\w+)$/m)[1];
        assert.equal(name === abi, pair.deploymentTarget);
        names.add(name);
        assert.ok(source.includes("network: " + networks[network].name + "\n"));
        assert.ok(source.includes("abi: " + abi + "\n"));
        assert.ok(source.includes("startBlock: " + config.startBlock + "\n"));
        assert.match(source, /handler: handleDeployment\s+filter:\s+kind: once/);
        const context = {
          deploymentTarget: pair.deploymentTarget,
          initialAdministrator: pair.initialAdministrator,
          deployTxHash: config.deployTxHash,
        };
        if (config === factory) context.registry = registry.address;
        for (const [key, value] of Object.entries(context)) {
          assert.ok(
            source.includes(key + ':\n        type: String\n        data: "' + value + '"'),
            key
          );
        }
        checkHandlers(source, abi);
      }
    }
    assert.equal(names.size, sources.length);
  }
});

test("generation rejects duplicate emitters and ambiguous deployment targets", t => {
  const dir = fixture(t);
  for (const field of ["registry", "factory", "deploymentTarget"]) {
    const [current, older] = networks.sepolia.kyc;
    const kyc = [current, { ...older, [field]: current[field] }];
    fs.writeFileSync(
      path.join(dir, "networks.json"),
      JSON.stringify({
        sepolia: { ...networks.sepolia, kyc },
      })
    );
    assert.throws(() => generate(dir, "sepolia"), /duplicate KYC source|one KYC deployment target/);
  }
});
