# Deploying the subgraph

Run these commands from the subgraph checkout. On a fresh checkout, run
`yarn install --frozen-lockfile` first. For the four-chain release, follow the
[v2.5.20 rollout and acceptance checks](./docs/V2_5_20_PROTOCOL_COMPATIBILITY.md).
`yarn rollout v2.5.20` builds all eight targets locally. Publishing requires
the explicit `--publish` flag.

The commands below deploy a single target. Run them one at a time in a given
checkout because each command regenerates the manifest and bindings.

## Goldsky

With the `goldsky` CLI installed, run `goldsky login` and authorize the intended
project in your browser, then deploy:

```sh
goldsky login
yarn deploy:goldsky:sepolia v2.5.20
```

Login is only needed when credentials are missing or you are switching projects.
When running the CLI over SSH, its browser callback listens on the remote
machine's loopback interface. Keep the login command running and, in a terminal
on the machine with your browser, forward the port shown in the login URL:

```sh
ssh -N -L 127.0.0.1:PORT:127.0.0.1:PORT user@host
```

Replace both `PORT` values with that callback port and `user@host` with your SSH
destination. Keep the tunnel open while completing browser authorization.
Each new login attempt may choose a different port.

The deployment name is `sepolia/v2.5.20`. Use the query URL from the CLI output
or Goldsky dashboard.

## Hinterlight

Put the existing credentials in this directory's gitignored `.env`, or export
them in your shell. The deploy script loads `.env` automatically and requires
all three variables:

| Variable | Used for |
| --- | --- |
| `GRAPH_ACCESS_TOKEN` | Creating the subgraph on `graph.hinterlight.net` |
| `GRAPH_DEPLOY_KEY` | Deploying to `graph.hinterlight.net` |
| `IPFS_BEARER_TOKEN` | `Authorization: Bearer …` when uploading to `ipfs.hinterlight.net` |

```sh
yarn deploy:hinterlight:sepolia v2.5.20
```

The script creates the subgraph if needed, uploads it, and prints
`https://graph.hinterlight.net/sepolia/v2.5.20`. Use the dotted version in
commands and public URLs. The script uses `sepolia/v2-5-20` inside Graph Node.

## Checks and other networks

Both deploy commands regenerate the selected network's manifest and bindings,
then build before publishing. For the full local release checks:

```sh
yarn netconfig sepolia
yarn verify:all-networks
yarn netconfig:check sepolia
```

Deployment requires an explicit version label and `deploymentTargetsReady: true`
in the selected chain descriptor. A successful upload still needs to finish
indexing: check `_meta { block { number } hasIndexingErrors }` on each endpoint
and wait for it to catch up without indexing errors before switching consumers.

The same shortcuts exist for `mainnet`, `plasma-mainnet`, and `plasma-testnet`;
replace `sepolia` in the script name only when that network's release is ready.

See [package.json](./package.json) for shortcuts,
[scripts/deploy.js](./scripts/deploy.js) for credentials and deployment behavior,
[configuration and builds](./docs/CONFIGURATION_AND_BUILDS.md) for network setup,
and the [v2.5.20 release notes](./docs/V2_5_20_PROTOCOL_COMPATIBILITY.md)
for the v2.5.12 factories, retained market history, rates, and KYC v2.
