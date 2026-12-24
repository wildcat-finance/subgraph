const assert = require("node:assert/strict");
const test = require("node:test");
const { loadChainConfig } = require("./chain-config");
const { checkMappings } = require("./check-indexed-release");

// At the Plasma checkpoint only the original open-term template had instances.
const config = loadChainConfig("plasma-mainnet");
function fixture() {
  const hooksTemplates = config.hooksTemplates.filter(t => !t.invalidatesDetachedCredentials)
    .map(t => ({ id: t.address.toLowerCase(), kind: t.kind, version: t.version,
      invalidatesDetachedCredentials: false }));
  const open = hooksTemplates.find(t => t.kind === "OpenTerm");
  return {
    hooksTemplates,
    hooksInstances: [1, 2, 3].map(id => ({
      id, kind: open.kind, version: open.version, hooksTemplate: { id: open.id }
    })),
    markets: [{ id: "legacy", version: "V2", eventGeneration: "LEGACY",
      delinquencyFeeBips: 0, timeDelinquent: 0, isIncurringPenalties: false }],
    falsePenalties: []
  };
}

test("requires known historical template and instance identities, even without markets", () => {
  const data = fixture();
  checkMappings(config, data);
  data.hooksTemplates.find(t => t.kind === "FixedTerm").kind = "Unknown";
  assert.throws(() => checkMappings(config, data), /Template kind/);
  const missing = fixture();
  missing.hooksInstances[0].version = "Unknown";
  assert.throws(() => checkMappings(config, missing), /Instance version/);
});

test("checks historical penalty time independently of the current legacy clock", () => {
  const data = fixture();
  data.falsePenalties.push({ id: "accrual" });
  assert.throws(() => checkMappings(config, data), /Zero-fee penalty time/);
  data.falsePenalties = [];
  data.markets[0].timeDelinquent = 200;
  assert.throws(() => checkMappings(config, data), /Zero-fee clock/);
  data.markets[0].eventGeneration = "V2_5";
  checkMappings(config, data);
});
