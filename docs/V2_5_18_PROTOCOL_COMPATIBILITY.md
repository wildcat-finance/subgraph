# Subgraph v2.5.18 for protocol v2.5.12

> Superseded by [v2.5.19](./V2_5_19_PROTOCOL_COMPATIBILITY.md). Both Ethereum
> deployments stopped at block 24,780,066. Use the new release for all four
> networks. The commands below describe the original rollout.

Publish the same release label to Goldsky and Hinterlight for all four networks.
Keep the previous routes available while the new deployments sync. Publishing
does not change the SDK, the app or any onchain registration.

## Source records

[Protocol deployment records at 9b22172](https://github.com/wildcat-finance/v2-protocol/tree/9b22172d91e050914fbd79c46440757f570afb90/deployments)
supply the addresses and start blocks. Each descriptor pins the SHA-256 of its
handoff and `kyc-v2.json`. Both mainnets use the corrected periodic handoff.
The superseded periodic init code is excluded. Both testnets keep their test
limits. Plasma testnet uses the handoff inside the ceremony evidence archive.
The remaining SphereX administration steps do not change these event sources.

| Descriptor | Chain ID | KYC registry / policy factory | Wrapper factory | Standard and revolving factories |
| --- | ---: | ---: | ---: | ---: |
| [Ethereum](../config/chains/mainnet.json) | 1 | 26638501 / 26638503 | 26688994 | 26689000 |
| [Plasma](../config/chains/plasma-mainnet.json) | 9745 | 40393631 / 40393635 | 41030065 | 41030084 |
| [Sepolia](../config/chains/sepolia.json) | 11155111 | 12345448 / 12345449 | 12394632 | 12394636 |
| [Plasma testnet](../config/chains/plasma-testnet.json) | 9746 | 41531011 / 41531014 | 42177949 | 42177974 |

All previously indexed v2.5.17 addresses retain their start blocks. Each chain
adds the standard, revolving, wrapper and access-list factories, borrower
identity registry, sentinel and current KYC pair. Sepolia also retains the KYC
registry and factory from blocks 12236617 and 12236619, plus the earlier pilot.
Select the single `KYC_POLICY` factory with `deploymentTarget: true`. Its registry
must also be marked current. Both generations retain their own event history.

## Build and publish

Run from the subgraph checkout with the [provider setup](../README.md).
The evidence check needs the pinned protocol checkout and `unzip`. The ABI
check uses Foundry artifacts from that release. Adjust the sibling path if needed.

```sh
protocol=../v2-protocol-v2.5.12-ceremony
yarn check:protocol-handoffs "$protocol"
yarn check:protocol-abis "$protocol/deploy-out"
yarn verify:all-networks
yarn netconfig:check sepolia
yarn rollout v2.5.18
```

The last command runs eight isolated local builds. Each gets its own generated
bindings and manifest. Inspect the logs under the printed `build/rollout-*` path.
The root `.env` is never copied. Confirm the Goldsky project and available
Hinterlight credentials before publishing.

**Publish all eight targets** only from the reviewed checkout.

```sh
yarn rollout v2.5.18 --publish
```

Uploads run independently. A failed upload does not roll back successful ones.
Check the per-target logs and retry just the failed target using its shortcut,
for example `yarn deploy:goldsky:plasma-testnet v2.5.18`. Avoid running multiple
single-target commands in the same checkout at once.

## Verify both hosts before routing traffic

The [checkpoints](../config/checkpoints-v2.5.18.json) capture the prior market
and wrapper ID sets, the current policy IDs and hashes, and the activation
template commitments. Market history comes from the market route in this table.
Sepolia's current KYC baseline comes from `sepolia/v2.1.10`. The other three
KYC baselines come from their v2.0.32 routes.

| Market route | Checkpoint block | Markets | Wrappers |
| --- | ---: | ---: | ---: |
| `mainnet/v2.0.32` | 26692001 | 91 | 18 |
| `plasma-mainnet/v2.0.32` | 41040299 | 4 | 0 |
| `sepolia/v2.5.17` | 12394661 | 515 | 42 |
| `plasma-testnet/v2.0.32` | 42178379 | 12 | 0 |

Sepolia's v2.1.10 market set is smaller. The five additional onchain markets
from [retired preview factories](./V2_5_17_PROTOCOL_COMPATIBILITY.md) remain
outside the historical target.

Run the read-only check with each direct provider URL. Use the Goldsky query URL
from the upload log. For example, on Hinterlight run

```sh
yarn check:indexed mainnet https://graph.hinterlight.net/mainnet/v2.5.18
```

Compare the reported indexed block with the chain head. A checkpoint match
alone does not establish freshness. The check compares exact historical ID sets,
five policy addresses and hashes, the current config digest, sentinel, wrapper
support and both live KYC approvals. It expects both testnets to be active.
A pre-activation mainnet can report `awaiting activation`.

After the Foundation **executes** the activation transaction on each mainnet,
wait for both hosts to index the execution block. Repeat the check on each with
`--active`. It requires both registrations, both wrapper approvals and all six
enabled template registrations with the approved addresses, init code hashes,
recipients and fees. The expected protocol fee is 500 bips. Check the gateway
route too before switching the app. Retire earlier factories separately.

## SDK handoff

- Use the v2.5 schema for all four network routes. Move the KYC queries to the
  same verified deployments. Update expected sentinels and enable wrappers on
  both Plasma chains. `deploymentTarget` identifies intended factories.
  `isRegistered` reflects observed ArchController events.
- Read `annualInterestUnits` and `commitmentFeeUnits` for exact rates. One unit
  is 20 ppm. Divide by 50,000 for the annual fraction. Historical rates in bips
  are multiplied by five. The compatibility fields round down to whole bips.
  Exact fields also cover snapshots, rate-change records and pending proposals.
- Scope override state by the market's sentinel. The new
  `SanctionOverrideStatus.id` is `sentinel-borrower-account`, using lowercase
  hex addresses with their prefixes. Historical and current sentinels can
  disagree about the same account.

## Local verification scope

A local Graph Node replayed both Sepolia registry generations and the current
KYC and ceremony sources on all four chains. All four reached their heads
without indexing errors. Both testnets matched the activation commitments.
The two mainnets had the required KYC approvals and awaited Safe execution.
The v3.2.21-beta SDK checkout's 88 v2.5 operations and four KYC operations
validated against the served schema. The four KYC operations also ran on
each replay and its active catalog matched the preceding KYC route.

The replays excluded earlier market history and started the ArchController
near each rotation. Only the full hosted sync can establish release parity
against the checkpoints above.
