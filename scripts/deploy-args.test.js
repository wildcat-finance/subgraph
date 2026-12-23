const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const repositoryRoot = path.resolve(__dirname, "..");
const deployScript = path.join(__dirname, "deploy.js");

function runDeploy(args, env = process.env) {
  return spawnSync(process.execPath, [deployScript, ...args], {
    cwd: repositoryRoot,
    encoding: "utf8",
    env,
  });
}

test("fails closed before building when the version is omitted", () => {
  const result = runDeploy(["goldsky", "sepolia", "sepolia"], {
    ...process.env,
    // A legacy environment fallback must not authorize a deployment.
    SUBGRAPH_VERSION_LABEL: "v9.9.9",
  });

  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /explicit version label/);
  assert.doesNotMatch(result.stdout + result.stderr, /yarn netconfig/);
});

test("fails closed before building when the version is malformed", () => {
  const result = runDeploy([
    "hinterlight",
    "sepolia",
    "sepolia",
    "latest",
  ]);

  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /vMAJOR\.MINOR\.PATCH/);
  assert.doesNotMatch(result.stdout + result.stderr, /yarn netconfig/);
});

test("fails closed before building when the provider is unknown", () => {
  const result = runDeploy(["unknown", "sepolia", "sepolia", "v2.5.8"]);

  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /Unknown provider/);
  assert.doesNotMatch(result.stdout + result.stderr, /yarn netconfig/);
});

test("fails closed before building when the network is unknown", () => {
  const result = runDeploy(["goldsky", "devnet", "devnet", "v2.5.8"]);

  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /Unknown network/);
  assert.doesNotMatch(result.stdout + result.stderr, /yarn netconfig/);
});

test("rejects unsafe subgraph names before invoking a shell", () => {
  const result = runDeploy([
    "goldsky",
    "sepolia",
    "sepolia;false",
    "v2.5.8",
  ]);

  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, /Invalid subgraph name/);
  assert.doesNotMatch(result.stdout + result.stderr, /yarn netconfig/);
});

test("does not publish a network with pending deployment targets", () => {
  // All four release descriptors are ready. Simulate a future pending
  // descriptor without letting a regression reach a real deploy command.
  const result = spawnSync(process.execPath, ["-e", `
    require("./scripts/chain-config").loadChainConfig = () => ({ deploymentTargetsReady: false });
    const fail = () => { throw Error("unexpected command"); };
    require("node:child_process").execSync = fail;
    require("node:child_process").spawnSync = fail;
    require("./scripts/deploy");
  `, deployScript, "goldsky", "mainnet", "mainnet", "v2.5.19"], {
    cwd: repositoryRoot, encoding: "utf8"
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Deployment targets for mainnet are pending/);
  assert.doesNotMatch(result.stdout + result.stderr, /yarn netconfig/);
});
