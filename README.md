# bun-buildpack

Scalingo buildpack for [Bun](https://bun.sh) apps.

## Detection

The buildpack activates when a `bun.lockb` or `bun.lock` file is present at the root of the app.

## Bun version resolution

By default, if no version is specified, the buildpack will:

1. Check `package.json` for the `packageManager` field (e.g. `"packageManager": "bun@1.1.0"`)
2. If `packageManager` doesn't exist, check `package.json` for `engines.bun`
3. If neither exists or `package.json` is not found, use `latest`

### Pin via `packageManager` (recommended)

```json
{
  "packageManager": "bun@1.1.0"
}
```

### Pin via `engines`

`engines.bun` also accepts a semver range; the newest matching release is installed:

```json
{
  "engines": {
    "bun": "1.3.x"
  }
}
```

> **Warning:** Not pinning a version means the buildpack will install the latest bun at build time, which may cause non-reproducible builds.

Bun and Node.js archives are checked against the `SHASUMS256.txt` published with their release before they are installed.

## Node.js

If your `package.json` includes an `engines.node` field, the buildpack will also install the newest Node.js release matching that semver range from [nodejs.org](https://nodejs.org/dist/):

```json
{
  "engines": {
    "node": "20.x"
  }
}
```

## Build steps

1. Installs Bun
2. Installs Node.js (if `engines.node` is set)
3. Runs `bun install --frozen-lockfile`
4. Runs `bun run build` when the `build` script exists
5. Removes dev dependencies
6. Runs `bun install --frozen-lockfile --production`

## Development

`bun run test` builds and starts sample apps in the `scalingo/scalingo-24` image, so it needs Docker.

`bin/compile` runs on its own Bun, the `@oven/bun-linux-x64-baseline` version and sha512 recorded in `bun.lock`, so Renovate updates both together.

## Usage on Scalingo

Set this buildpack in your `scalingo.json` or via the Scalingo dashboard:

```json
{
  "stack": "scalingo-24",
  "buildpacks": [
    {
      "url": "https://github.com/proconnect-gouv/bun-buildpack"
    }
  ]
}
```

Or via CLI:

```bash
scalingo env-set BUILDPACK_URL=https://github.com/proconnect-gouv/bun-buildpack
```

## Inspired by

- [confact/bun-buildpack](https://github.com/confact/bun-buildpack)
- [proconnect-gouv/hyyypertool scalingo/buildpack](https://github.com/proconnect-gouv/hyyypertool/tree/scalingo/buildpack)
- [oven-sh/setup-bun](https://github.com/oven-sh/setup-bun)
