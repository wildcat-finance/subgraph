#!/usr/bin/env node
// Each deploy command rewrites its manifest, bindings and build directory.
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { REPO_ROOT, loadAllChainConfigs } = require("./chain-config");
const version = "v" + require("../package.json").version;
const providers = ["goldsky", "hinterlight"];
const credentials = ["GRAPH_ACCESS_TOKEN", "GRAPH_DEPLOY_KEY", "IPFS_BEARER_TOKEN"];
const inputs = [
  "abis", "config", "network-specific-abis", "scripts", "src", "schema.graphql",
  "tsconfig.json", "package.json", "yarn.lock"
];

function plan(args) {
  if (args[0] !== version || args.length > 2 || (args.length === 2 && args[1] !== "--publish")) {
    throw Error("Usage: yarn rollout " + version + " [--publish]");
  }
  const { configs } = loadAllChainConfigs();
  const jobs = configs.flatMap(({ network, deploymentTargetsReady }) => {
    if (!deploymentTargetsReady) throw Error("Pending targets for " + network);
    return providers.map(provider => ({ network, provider, name: network + "-" + provider }));
  });
  return { jobs, publish: args[1] === "--publish" };
}

function prepare(root, name) {
  const cwd = path.join(root, name);
  fs.mkdirSync(cwd);
  for (const item of inputs) {
    fs.cpSync(path.join(REPO_ROOT, item), path.join(cwd, item), { recursive: true });
  }
  fs.symlinkSync(path.join(REPO_ROOT, "node_modules"), path.join(cwd, "node_modules"), "dir");
  return cwd;
}

function run(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, options);
    child.once("error", reject);
    child.once("close", code => code === 0 ? resolve() : reject(Error(command + " exited " + code)));
  });
}

async function main(args) {
  const { jobs, publish } = plan(args);
  const hinterlight = { ...process.env };
  if (publish) {
    require("dotenv").config({ path: path.join(REPO_ROOT, ".env"), processEnv: hinterlight });
    const missing = credentials.filter(name => !hinterlight[name]);
    if (missing.length) throw Error("Missing " + missing.join(", "));
    execFileSync("goldsky", ["--version"], { stdio: "ignore" });
  }
  const common = { ...process.env };
  for (const key of credentials) delete common[key];

  const build = path.join(REPO_ROOT, "build");
  fs.mkdirSync(build, { recursive: true });
  const root = fs.mkdtempSync(path.join(build, "rollout-" + version + "-"));
  console.log((publish ? "Publishing " : "Local builds only for ") + version + ". Logs in " + root);
  const work = jobs.map(job => ({ ...job, cwd: prepare(root, job.name) }));
  const results = await Promise.allSettled(work.map(async ({ network, provider, name, cwd }) => {
    const fd = fs.openSync(cwd + ".log", "wx", 0o600);
    const env = publish && provider === "hinterlight" ? hinterlight : common;
    const options = { cwd, env, stdio: ["ignore", fd, fd] };
    try {
      if (publish) {
        await run(process.execPath, ["scripts/deploy.js", provider, network, network, version], options);
      } else {
        await run("yarn", ["netconfig", network], options);
        await run("yarn", ["build"], options);
        await run(process.execPath, ["scripts/generate-manifest.js", network, "--check"], options);
      }
      console.log(name + (publish ? " uploaded" : " built"));
    } finally {
      fs.closeSync(fd);
    }
  }));
  for (const [i, result] of results.entries()) {
    if (result.status === "rejected") {
      console.error(jobs[i].name + " failed. See " + jobs[i].name + ".log");
      process.exitCode = 1;
    }
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { plan };
