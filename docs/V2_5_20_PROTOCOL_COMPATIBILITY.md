# Subgraph v2.5.20 for protocol v2.5.12

Reindex Ethereum, Sepolia, Plasma mainnet and Plasma testnet on both providers.
The GraphQL schema, [protocol sources](./V2_5_18_PROTOCOL_COMPATIBILITY.md#source-records),
start blocks and activation batches are unchanged. Keep current routes serving
traffic until the replacements have passed verification.

## Historical corrections

- **Hooks identity.** The v2.5.2 template configuration covered Sepolia. The
  v2.5.18 rollout added new templates on the other chains but omitted their
  seven original templates. Those addresses store initcode and return empty
  bytes for `version()`. The descriptors now pin the historical versions
  without enabling the newer credential invalidation rule. For an unresolved
  legacy template, the deployment handler retries `version()` on the instance.
  Unsupported versions retain `Unknown`.
- **Delinquency.** Legacy markets with a zero delinquency fee skip the clock
  update. This corrects 61 accrual records and four false penalty flags at
  the checkpoints. V2.5 retains its stored clock and explicit charge duration.
- **Wrapper basis.** The July 27, 2026 Sepolia preview used floor rounding
  with legacy events. In [block 11,380,518](https://sepolia.etherscan.io/tx/0x94a24794c0f91497a1997a42ab0d27362caada880fd4ba80622961aa13a8b9be),
  the market transfer at log 628 must match the wrapper deposit at log 630.
  The expected amounts are `1000000000000000000` shares and
  `1000000095129366902` units of principal basis. Earlier implementations
  retain half-up rounding.
- **V1 fee recipients.** Before any fee configuration event, initialize the
  recipient to the full 20-byte zero address. This corrects 7 Ethereum and
  60 Sepolia markets.

## Build and publish

Follow the [provider setup](../README.md). Run the local checks in the
subgraph checkout with the protocol worktree alongside it.

```sh
protocol=../v2-protocol-v2.5.12-ceremony
yarn check:protocol-handoffs "$protocol"
yarn check:protocol-abis "$protocol/deploy-out"
yarn verify:all-networks
yarn netconfig:check sepolia
yarn rollout v2.5.20
```

Confirm the destination projects before publishing all eight targets.

```sh
yarn rollout v2.5.20 --publish
```

Record each query URL and deployment ID from the per-target logs under
`build/rollout-*`. Retry individual failed uploads with the provider
[shortcuts](../README.md).

## Verify both providers

Compare each direct endpoint's deployment ID and indexed block with the
upload record and chain head. Once caught up, run the check on each URL.

```sh
yarn check:indexed mainnet https://graph.hinterlight.net/mainnet/v2.5.20
```

The [fixed checkpoints](../config/checkpoints-v2.5.18.json) include the
historical stock templates and instances. Their counts were checked on
v2.5.19 and their identities reconciled with factory registrations and
deployed instance versions. Later third-party hooks fall outside this set.

| Network | Block | Templates | Instances | Instances corrected | Markets affected by hooks identity |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ethereum | 26,692,001 | 3 | 46 | 46 | 84 |
| Sepolia | 12,394,661 | 31 | 207 | 0 | 0 |
| Plasma mainnet | 41,040,299 | 2 | 3 | 3 | 4 |
| Plasma testnet | 42,178,379 | 5 | 5 | 5 | 12 |

The check verifies template and instance identities, credential behavior,
legacy clocks and accrual records, V1 recipients and the Sepolia deposit
alongside the [market, wrapper, KYC and activation checks](./V2_5_18_PROTOCOL_COMPATIBILITY.md#verify-both-hosts-before-routing-traffic).
Testnets require activation. Each mainnet may report `awaiting activation`
until the Foundation executes its batch. After both providers index that
execution, rerun each check with `--active` and verify the gateway before
switching consumers.
