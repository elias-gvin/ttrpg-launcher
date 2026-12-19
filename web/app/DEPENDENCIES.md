# Installing the web app

Run these commands from `web/app` in a clean checkout. [npm ci](https://docs.npmjs.com/cli/v12/commands/npm-ci/) replaces the local dependency directory and uses the committed lockfile.

```sh
npm ci
npm test
npm run build
```

Project [npm settings](.npmrc) skip package lifecycle scripts during installation and save exact versions for newly added dependencies. Existing ranges stay in the manifest. Explicit test and build tasks still run code from dependencies. Keep private game folders, presets and credentials outside the build environment.

When changing packages, review the manifest and lockfile together. Check newly introduced package sources, integrity hashes, transitive changes and install hooks. Keep platform-specific optional packages available for native tools such as esbuild. If a package needs a hook, investigate that package before enabling any scripts.

## Verification on Linux

On 19 December 2026 a temporary checkout with Node 24.15.0 and npm 12.2.2 installed 388 packages without install scripts. All 323 tests passed and the production build completed. The lockfile contains 457 package entries with registry URLs and integrity fields. Three entries declare install hooks, for esbuild, @parcel/watcher and fsevents.

npm warned about the Node 26 range declared by dice-roller 5.5.4, older React peer ranges inside Excalidraw and deprecated sliced 1.0.1. Recheck these when updating. This run covers Linux only. It does not certify the contents of packages or test the browser call.
