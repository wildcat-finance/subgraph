# Sepolia subgraph v2.5.17

This release indexes the protocol v2.5.10 rotation and KYC v2 from their
deployment blocks. Use `sepolia/v2.5.17` on Goldsky and Hinterlight.
The Sepolia descriptor pins the finalized handoff with SHA-256
`ce1f4a2dd9e9067236abd7d554130701eb3bf51cd1475acf4337a5c3f2fc3b34`.
[Protocol handoff](https://github.com/wildcat-finance/v2-protocol/blob/576741f4bd6cb4eb5fc32a286d77fd0c2e259650/deployments/sepolia/handoff-v2.5.10.json) · [Transaction receipts](https://github.com/wildcat-finance/v2-protocol/blob/576741f4bd6cb4eb5fc32a286d77fd0c2e259650/deployments/sepolia/receipts-v2.5.10.json)

| Source | Address | Start block |
| --- | --- | ---: |
| Standard hooks factory | `0xdE957747C5B2a6831C947ec0fB33031b09f9c1EA` | 12236595 |
| Revolving hooks factory | `0xbb18598f0dF5b1f039b236A6203aF640ca807893` | 12236601 |
| ERC-4626 wrapper factory | `0x21017078c8f135b897D952d332FA4F29884dCccA` | 12236590 |
| KYC registry | `0x14CF89a3AB6D624236fc10B6c8148e5a845861D2` | 12236617 |
| KYC policy factory | `0xA658f9c41a93BE2B2e75C0C759c6ee42777515E8` | 12236619 |

New markets use the v2.5.10 standard or revolving hooks factory. Both register the
new open, fixed, and periodic templates. The borrower identity registry and the
current access-list factory keep their original addresses and start blocks.
[Sepolia descriptor](../config/chains/sepolia.json)

## Historical coverage

At finalized block `12236674` (`0xbefacdf11b987ec00b2d05c89b4fa8501dc9b6495f820a64214d117787c06f11`),
Goldsky and Hinterlight served identical sets of **503 markets and 40 wrappers**
on v2.5.16. An archive log scan from block `4796511` found 357 of those markets
and 199 hooks instances on the retained hooks factories. The wrapper factories'
deployment logs accounted for all 40 wrappers.

- The v2.5.9 standard factory deployed one hooks instance and one market.
  The v2.5.9 revolving factory deployed neither and is omitted from the manifest.
  The v2.5.4 revolving factory, both v2.5.5 hooks factories, and the v2.5.5
  wrapper factory also remain empty and omitted. Their inventory records retain
  their addresses and start blocks. The protocol inventory still marks the four
  empty hooks factories as indexed, so its cross-repo checker flags them.
- The v2.5.9 wrapper factory has deployed zero wrappers. The existing market
  `0xc05d8121a9bdd83fe94ebda95236f071538b4508` pins that factory and has no
  registered wrapper. A simulated `createWrapper` succeeded at the checkpoint.
  Keep indexing its factory from `12170117`. The v1 wrapper factory also remains
  an event source because the v2.5.10 facade delegates legacy market wrapping to it.
- The April 19, 2026 revolving preview and the three 2024 test factories stay
  retired. All five of their market addresses were absent on both v2.5.16 hosts
  at the checkpoint. The July 2026 preview wrapper factory remains indexed from
  its original block.

## KYC v2

`KYCRegistry` records the administrator and pending administrator.
`KYCKeeper` tracks writers. `KYCAccount.registered` tracks registration
independently of whether the lender has flags. Read `KYCFlagBank` and
`KYCBitExpiry` together. A cleared bit loses its expiry. A required bit
with an expiry is active through that timestamp, inclusive. A forbidden
bit blocks eligibility until cleared.

The policy factory records both constructor allowlist entries at block
`12236619`. Its `RoleProviderDeployed` event supplies the provider address,
policy hash, name, and immutable per-bank masks. These providers appear as
`RoleProviderInstance.kind = KYC_POLICY`. Policy contracts emit no events.
The v2.5.9 pilot retains kind `KYC` and its original membership history.

`KYCBorrowerAllowance` tracks allowance and used slots. `KYCHooksAuthorization`
tracks the hooks instance's pinned borrower, approved and reclaimed counts, and
whether it holds an unreclaimed slot. `attachmentEnabled` controls new policy
attachments. A borrower allowance cut leaves existing slots in place.
[KYC contract semantics](https://github.com/wildcat-finance/v2-protocol/blob/02955b151f19f2b6487b90e720f81cabd6e8adca/docs/integrations/kyc-role-provider.md)

## Cached lender access

The three v2.5.10 stock templates set `HooksTemplate.invalidatesDetachedCredentials`.
For those hooks, compare `LenderHooksAccess.lastGrant.eventIndex` with
`lastProvider.removedEvent.eventIndex`. A grant at or before the last removal
is stale, including a removal and reattachment in the same block.
Revoking the grant or blocking the lender clears `lastGrant`. The attachment's
current approval, TTL, and credential timestamp still apply. Older stock templates
retain their original cache behavior. Market-specific known-lender rights are separate.
[Access events](https://github.com/wildcat-finance/v2-protocol/blob/02955b151f19f2b6487b90e720f81cabd6e8adca/docs/integrations/events.md)

## Verification

A local Graph Node replayed the rotation from block `12236590`. At block
`12236674`, it returned the six template registrations, both wrapper approvals,
both KYC hooks-factory approvals, and the registry's deployment block and
administrator. `_meta.hasIndexingErrors` was `false`. The `IndexerDeployment`
digest was `b4f0316c7b3cfceb70e6e71686c6d6b7732c09a59bdba2d16e6924b10697f944`.

After publishing, repeat those checks on Goldsky and Hinterlight at the same
block hash. Compare each host's full market and wrapper address sets with
v2.5.16 before switching consumers.
