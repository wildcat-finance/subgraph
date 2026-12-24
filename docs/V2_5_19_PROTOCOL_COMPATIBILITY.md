# Subgraph v2.5.19 for protocol v2.5.12

> [v2.5.20](./V2_5_20_PROTOCOL_COMPATIBILITY.md) corrects the historical
> data issues found during reconciliation. Use its rollout instructions.

Use `v2.5.19` for Ethereum, Sepolia, Plasma mainnet and Plasma testnet on
both Goldsky and Hinterlight. Keep the existing production routes serving
traffic while the replacements sync.

## Ethereum wrapper indexing

Both Ethereum v2.5.18 deployments stopped at block 24,780,066. The original
wrapper factory emitted `WrapperDeployed` at log 247 in
[`0x180fdbcd…0055ca`](https://etherscan.io/tx/0x180fdbcd3d0cf0ba8b6c1be1e77cec0c07562515748e26bb2be38526af0055ca).
Creating a token triggered Chainlink feed discovery. Graph Node needed
`ChainlinkFeedRegistry` in the wrapper factory's own ABI list.

Every indexed wrapper factory now declares the registry and aggregator ABIs.
The local replay started at 24,780,065 with the original factory and its
wrapper template. It reproduced the failure on v2.5.18 and matched the
corrected event and token links against the transaction receipt. The full
hosted sync still needs the history checks below.

## Legacy revolving markets

The legacy `CombinedHooks` template now declares `IWildcatMarketRevolving`.
Temporary reserve ratio events can refresh a legacy revolving market's
commitment fee and drawn amount through the shared snapshot helper. Sepolia
still indexes markets from both legacy revolving factories.

The GraphQL schema, compiled handlers, [protocol sources](./V2_5_18_PROTOCOL_COMPATIBILITY.md#source-records)
and [SDK handoff](./V2_5_18_PROTOCOL_COMPATIBILITY.md#sdk-handoff) are unchanged.
Reuse the [original checkpoints](../config/checkpoints-v2.5.18.json). They
come from earlier market and KYC routes and the protocol ceremony.

## Build and publish

Use the [provider setup](../README.md). From the reviewed checkout, run the
local checks with the protocol worktree alongside the subgraph worktree.

```sh
protocol=../v2-protocol-v2.5.12-ceremony
yarn check:protocol-handoffs "$protocol"
yarn check:protocol-abis "$protocol/deploy-out"
yarn verify:all-networks
yarn netconfig:check sepolia
yarn rollout v2.5.19
```

Confirm the Goldsky project and Hinterlight credentials. Publish all eight
targets with the explicit flag.

```sh
yarn rollout v2.5.19 --publish
```

Save each query URL and deployment ID from the per-target logs. If an upload
fails, retry only that target using its [shortcut](../README.md).

## Verify before switching consumers

Check each direct URL against its chain head. Require the expected deployment
ID and no indexing errors. On Ethereum, confirm both hosts pass block
24,780,066. Once caught up, run the release check for every network and host.

```sh
yarn check:indexed mainnet https://graph.hinterlight.net/mainnet/v2.5.19
```

The [checkpoint table](./V2_5_18_PROTOCOL_COMPATIBILITY.md#verify-both-hosts-before-routing-traffic)
includes 91 markets and 18 wrappers on Ethereum. Both testnets must be active.
Each mainnet can report `awaiting activation` until the Foundation executes
its batch. Once both providers index that execution, repeat the check with
`--active` on each provider and verify the gateway before switching the app.

Remove only the eight superseded `v2.5.18` deployments after confirming no
consumers use them. Protocol factory retirement is a separate operation.
