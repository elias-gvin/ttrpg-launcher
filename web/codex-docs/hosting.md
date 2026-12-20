# Hosting and releases for TTRPG.Ninja

On 20 December 2026 the GM chose Cloudflare Pages for [Q15 and G17](wishes.md).
The [GitHub repository](https://github.com/elias-gvin/ttrpg-ninja) connects directly to the Pages project `ttrpg-ninja`.

| Branch | Address | Purpose |
| --- | --- | --- |
| `develop` | [develop.ttrpg-ninja.pages.dev](https://develop.ttrpg-ninja.pages.dev/) | Development and public testing. Pages builds this preview on pushes to `develop`. |
| `main` | [ttrpg-ninja.pages.dev](https://ttrpg-ninja.pages.dev/) | Stable releases. Use this origin for games, invitations and OBS. |

## Publishing a change

1. **Deploy from develop** means publish to the test site. Push the candidate to `origin/develop`. If that commit is already there, check its deployment first. To rebuild the current remote head, run `cf pages deployments create ttrpg-ninja --branch develop`. Verify the commit and status with `cf pages deployments list --project-name ttrpg-ninja --env preview`, then check the [player and GM flows](playtest.ru.md) in a disposable game.
2. **Release to production** requires a separate request. Between games, fast-forward `main` to the exact commit tested on `develop` and push `main`. If development continued, use the tested commit ID. Check the stable URL after Pages reports success.
3. If a build fails, check its log in Workers & Pages. The previous successful build stays live. Fix the issue in development and repeat the preview.

### Moving from the old test site

The GM retired the separate `test` branch on 20 December 2026. Cloudflare derives the [preview alias](https://developers.cloudflare.com/pages/configuration/preview-deployments/) from the branch name. The old [test address](https://test.ttrpg-ninja.pages.dev/) no longer receives updates. Use the `develop` address above for new rehearsals. Browser storage and device permissions are separate for each address. Reopen any test folder explicitly and copy fresh test invitations and OBS links from the new address. The stable address stays the same.

### Checking a transport change

After a successful preview build, run this separately from the Pages build in `web/app` with Chromium installed.

```sh
npm run test:live -- https://develop.ttrpg-ninja.pages.dev/
```

The check uses real VDO.Ninja signalling with a disposable game, synthetic media and separate browser profiles. Verify guest approval, cancellation and confirmation of a seat move, retention of the old draft, and an attachment sent and deleted on the new device. Record the checked commit and any service interruption. Keeping this check separate lets local tests and builds run when signalling is unavailable. Run `npm run build && npm run test:live` for the same check on the local build.

### Pages configuration

Pages uses [branch controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/) to limit automatic previews to `develop`. The production branch is `main`.

| Pages setting | Value |
| --- | --- |
| Root directory | `web/app` |
| Build command | `npm test -- --no-file-parallelism --testTimeout=20000 && npm run build` |
| Output directory | `dist` |

Pages runs test files one at a time to reduce contention during the Markdown timing checks. Their 200 ms threshold stays in place. The layout test can exceed five seconds on a shared builder, so Pages allows up to 20 seconds per test. All tests must pass before the build runs.

Pages serves [static assets](https://developers.cloudflare.com/pages/functions/pricing/) from `dist/`. Keep game folders, invitation keys, logs and recordings off the web host. VDO.Ninja continues to provide signalling and relay services when needed.

## Optional custom domain

The free addresses above need no domain purchase. The following options are saved for later. Moving to a new origin would require updating invitations and OBS links and planning how to access existing browser storage.

| Purpose | Proposed setup | Reason |
| --- | --- | --- |
| Registration | [Porkbun](https://porkbun.com/tld/ninja) for `ttrpg.ninja` if available | Check the renewal price before buying. The registrar [allows nameserver changes](https://kb.porkbun.com/article/22-how-to-change-nameservers), so moving DNS providers does not require transferring the domain. |
| DNS and HTTPS | Cloudflare DNS and [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) | Keep the existing Pages project and add a domain. |
| Stable site | `ttrpg.ninja` from `main` | Use a short address for invitations and OBS. |
| Testing | `dev.ttrpg.ninja` from `develop` | Keep test traffic and browser storage separate. |
| Public docs | Optional `docs.ttrpg.ninja` | [E07](wishes.md#documentation-and-support) tracks the site. Publish only material intended for players and GMs. |

The earlier hosting option was [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) with [Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Pages already provides the two desired addresses.

## Optional project email

If a [Proton Mail custom domain](https://proton.me/support/custom-domain-cloudflare) slot is available, add `ttrpg.ninja` in Proton Mail and enter the mail records in Cloudflare DNS. A project address such as `feedback@ttrpg.ninja` could serve **Report a problem** through `feedback.email` in [public/config.js](../app/public/config.js). The address would be public. Mail setup is independent of the web deployment.
