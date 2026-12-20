# Releases

Use `develop` for development and testing. A request to deploy from `develop` or to test means publish the requested revision to the [test site](https://develop.ttrpg-ninja.pages.dev/) via `origin/develop`. Keep the retired `test` branch deleted.

Push to `main` only for an explicitly requested production release. Verify the deployed commit and site before reporting success. See the [release guide](web/codex-docs/hosting.md).

When interacting with Cloudflare, use the cf CLI unless the project has a Wrangler configuration file.
