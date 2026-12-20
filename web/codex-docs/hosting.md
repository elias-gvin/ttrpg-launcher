# Hosting and releases for TTRPG.Ninja

On 20 December 2026 the GM chose Cloudflare Pages for [Q15 and G17](wishes.md).
The [GitHub repository](https://github.com/elias-gvin/ttrpg-ninja) connects directly to the Pages project `ttrpg-ninja`.

| Branch | Address | Purpose |
| --- | --- | --- |
| `develop` | Local development | Day-to-day work. Pushes here leave both sites alone. |
| `test` | [test.ttrpg-ninja.pages.dev](https://test.ttrpg-ninja.pages.dev/) | Public preview. The [branch alias](https://developers.cloudflare.com/pages/configuration/preview-deployments/) keeps the test link stable across successful builds. |
| `main` | [ttrpg-ninja.pages.dev](https://ttrpg-ninja.pages.dev/) | Stable releases. Use this origin for games, invitations and OBS. |

## Publishing a change

1. Push a candidate from the working branch to `test`. Wait for Pages to finish, then check the [player and GM flows](playtest.ru.md) on the test site with a disposable game folder. The two sites have separate browser storage, but both can access a folder you explicitly select.
2. Between games, advance `main` to the exact commit you checked on `test`. If development continued, use the tested commit ID. Check the stable URL after Pages reports success.
3. If a build fails, check its log in Workers & Pages. The previous successful build stays live. Fix the issue in development and repeat the preview.

### Checking a transport change

After a successful preview build, run this separately from the Pages build in `web/app` with Chromium installed.

```sh
npm run test:live -- https://test.ttrpg-ninja.pages.dev/
```

The check uses real VDO.Ninja signalling with a disposable game, synthetic media and separate browser profiles. Verify guest approval, cancellation and confirmation of a seat move, retention of the old draft, and an attachment sent and deleted on the new device. Record the checked commit and any service interruption. Keeping this check separate lets local tests and builds run when signalling is unavailable. Run `npm run build && npm run test:live` for the same check on the local build.

### Pages configuration

Pages uses [branch controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/) to limit automatic previews to `test`. The production branch is `main`. There is no separate release step through `production`.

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
| Testing | `dev.ttrpg.ninja` from `test` | Keep test traffic and browser storage separate. |
| Public docs | Optional `docs.ttrpg.ninja` | Publish only material intended for players and GMs. |

The earlier hosting option was [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) with [Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Pages already provides the two desired addresses.

## Optional project email

If a [Proton Mail custom domain](https://proton.me/support/custom-domain-cloudflare) slot is available, add `ttrpg.ninja` in Proton Mail and enter the mail records in Cloudflare DNS. A project address such as `feedback@ttrpg.ninja` could serve **Report a problem** through `feedback.email` in [public/config.js](../app/public/config.js). The address would be public. Mail setup is independent of the web deployment.
