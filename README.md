# convex-fleet demo

A live demo of [`@sayedhfatimi/convex-fleet`](https://www.npmjs.com/package/@sayedhfatimi/convex-fleet), a Convex component that creates and records cloud servers, reserved IPs, firewalls, SSH keys and images on Hetzner, AWS, Vultr, Linode, DigitalOcean and Google Compute Engine, keeps a register of everything it creates, sweeps leaks by fleet id, keeps a live catalog of types and prices, fails over across declared regions and reports when a server has booted.

Try it at [demo.convex-fleet.dev](https://demo.convex-fleet.dev). The component's docs are at [convex-fleet.dev](https://convex-fleet.dev), and its source is on [GitHub](https://github.com/sayedhfatimi/convex-fleet).

**Nothing in this demo is a real server, and nothing a visitor does can cost money.** Servers are created on a _simulated_ Hetzner: the component runs its real Hetzner adapter, but the accounts are declared `simulated`, so their calls go to a Hetzner-compatible stand-in this app serves from its own Convex HTTP routes, and never carry a credential. The real catalog of the five providers is shown read-only.

## What the demo shows

One signed-in visitor works with their own servers. Every panel sits beside an excerpt of the demo's own source.

- **The live catalog** (signed out too). Each provider's types by location, with hourly and monthly net prices in the account's currency, the provider's stock signal as it gives it (`true`, `false`, or unknown), deprecations, and when it was synced. AWS prices are marked best-effort where the Price List API may lack some.
- **Servers in a region.** Region `europe` has three candidates on two simulated accounts. Each server's row moves from `requested` to `creating`, `created` and `booted`, or to `failed` with the component's reason, and shows where it really landed, its failover attempts, its cost at creation, its IP and a countdown to its expiry, with **Power off**, **Power on**, **Reboot** and **Delete**. Beside it, what the simulated Hetzner holds, with each server's labels: the fleet id and the row's token.
- **Failover.** Mark `fsn1` or `nbg1` out of stock (for your own servers only) and create again: the simulated Hetzner answers Hetzner's own `412 resource_unavailable`, the first attempt is `failed`, and the next candidate's attempt is created in the same chain.
- **A lost answer.** "Lose the next answer" makes the server, then answers 503. The row becomes `unknown`, never `failed`; within a couple of minutes `tick` (every minute) finds the server by its token and the row moves to `created`, with no second server.
- **The booted signal and its deadline.** A server that "calls home" is `booted` 5 to 20 seconds after it is created: the simulated Hetzner reads the booted URL and its single-use token from the rendered boot script and POSTs the token once, in a JSON body, as cloud-init would (the token never goes in a URL, which access logs record). A server that "never calls home" raises `bootMissed` at the 2-minute deadline.
- **Keep the IP, lose the server.** A reserved IP outlives the server it is given to: delete the server, and the IP stays for the next one. A create with an IP is pinned to its account and location, with no failover.
- **The sweep.** Plant a leaked server (this fleet's id, no row), another fleet's server and an unlabelled one, then sweep: after the 1-minute grace the leak is deleted, the other two are reported and left alone, and a live row's server is never touched.
- **Adopt what is there.** Plant an "existing" server and adopt it: its row is `adopted` and `protected`, its labels are set in place, the sweep never deletes it, and Delete answers `PROTECTED` until it is unprotected.
- **Activity.** A live list of the visitor's `onEvent` events: status changes, `booted`, `bootMissed`, `attachFailed`, `deleteRefused`, `deleteStuck`, `sweepDeleted`, `sweepReported`.

The page also lists what this demo can't show (real servers, the AWS, Vultr, Linode, DigitalOcean and Google Compute Engine create paths, images and snapshots, tenants beyond "you", usage over time, dry-run sweeps) and why, with links to the docs.

## Why nothing here can cost money

- **The visitors' fleet has only simulated accounts.** A `simulated: true` account never calls the app's `credentials` handle: every call gets a fixed placeholder credential and goes to the account's `endpoint`, here `${CONVEX_SITE_URL}/fake/<FAKE_PROVIDER_KEY>/<account>/v1`. The demo's handle for that fleet throws, so a call would show as a `CREDENTIALS` failure, never as a credential sent.
- **The real accounts are in a second `Fleet`, `catalogFleet`, used only by the hourly catalog cron.** Its credentials handle answers only the `catalog` and `quota` purposes, and only under this deployment's fleet id: for a configured account under that fleet id any other purpose throws, so the component refuses it with `CREDENTIALS`, while another fleet id, or an account with none of its variables set, gets `null` for every purpose. Hetzner gets a Read token from an empty project, DigitalOcean a token scoped to `regions:read`, `sizes:read` and `account:read`, AWS an IAM user allowed only the seven Describe, Pricing and Service Quotas reads the catalog needs. Vultr and Linode answer their catalog with no token, so the demo holds no key for them. No public function calls `catalogFleet` except to read the synced catalog tables, and a test scans the source for any other call.
- **Every public function takes the person from the sign-in**, never from its arguments; a test scans every public function's arguments for tenant, account, endpoint, expiry, protection and fleet-id fields.

## Sign-in

Sign-in is Convex Auth 2.1.0 with username and password, as in the [convex-objects demo](https://github.com/sayedhfatimi/convex-objects-demo): "Start a demo session" generates a random username and password in the browser, signs up, and keeps neither. The app exports no password sign-in and no password change. A session lasts at most 24 hours.

## Limits, expiry and retention

- **Servers.** At most 3 live servers and 2 live reserved IPs per person. Every server a visitor creates expires 5 or 10 minutes after it is made, as the visitor picks; the sweep deletes it through the normal delete path. An adopted server is protected and has no expiry: it stays until its visitor unprotects and deletes it, and the simulated Hetzner drops it after 2 hours. A reserved IP lives 20 minutes: the core has no expiry on reserved IPs, so the demo's own `ipExpiry` cron deletes it each minute once it is due, after deleting any server holding it (the component refuses to delete a reserved IP a live server holds, as Hetzner would for a running server).
- **Rate limits.** Sign-ups: one every 3 seconds in bursts of 10, and 1,000 a day. Writes: 20 a minute per person, in bursts of 10. Creates (a region create counts once, whatever its failover attempts; a reserved IP counts too): 30 a day per person, 3,000 a day in all. Planted resources: 20 a day per person, 1,000 a day in all. "Sweep now": once every 30 seconds across the demo. Daily windows reset at 00:00 UTC. A refused call spends no shared budget.
- **The simulated Hetzner is bounded.** Past 2,000 live resources it refuses creates with Hetzner's own `403 resource_limit_exceeded`, so a full simulator reads as "the provider is full". It drops servers, IPs and planted resources older than 2 hours, but never the declared firewall or key set, which the component makes once per account and reuses. It POSTs only to the deployment's own booted URL, once per create, and stores no boot script; the token lives only in that one scheduled POST's arguments.
- **People and their data are deleted 24 hours after sign-up.** A cron every 5 minutes deletes each person's live servers and IPs through the component, then their simulated resources, activity, Convex Auth sessions, username, per-person limits and user row.
- **The register's own history** is purged by the component's retention option, `retention: { rows: "1d", sweep: "1d" }`, the shortest it allows: deleted and failed rows go a day after they ended (a protected row, a live one, one whose resource may still exist, or a failover chain while any attempt in it is live is kept; a chain goes only whole), and sweep and adoption runs a day after they finished, with their findings. Sightings, the first-seen time a resource with no provider creation time counts its grace from, are kept until the sweep hasn't listed them for 7 days.
- No cookies, no analytics, no web fonts and no third-party requests from the page.

## What remains

1. **The simulated Hetzner has a public URL.** Its routes sit under a path key (`FAKE_PROVIDER_KEY`, not a provider credential) only to keep drive-by traffic off; anyone who learned it could create simulated resources directly, bounded by the 2,000-resource cap and the 2-hour janitor.
2. **Convex Auth leaves a little residue** per sign-up (the password component's row and the core's `createdUserIds` row), as in the convex-objects demo. The daily sign-up limit bounds it.
3. **Sign-ups are anonymous.** Only the global limits stop someone using up a daily budget.

## Run it yourself

You need [Bun](https://bun.sh). No provider account or key is needed: Vultr's and Linode's catalogs need none, and the servers are simulated.

```sh
bun install
bun run dev:backend
```

`bun run dev:backend` starts a local Convex backend and writes `.env.local` with `VITE_CONVEX_URL`. Then set the two variables the backend reads:

```sh
bunx --bun convex env set FLEET_ID demolocal
bunx --bun convex env set FAKE_PROVIDER_KEY "$(openssl rand -hex 16)"
```

In a second terminal start the page with `bun run dev`. The Hetzner, DigitalOcean and AWS catalogs appear once `HETZNER_CATALOG_TOKEN`, `DO_CATALOG_TOKEN`, or `AWS_CATALOG_ACCESS_KEY_ID` and `AWS_CATALOG_SECRET_ACCESS_KEY` are set. Set both AWS variables or neither: an account with only some of its variables set is still declared, and its catalog sync fails with `CREDENTIALS` rather than leaving it out unseen. Until a Hetzner catalog has synced, the simulated Hetzner prices its three types with stand-in figures.

`bun run check` runs Biome, the type checks for the app, `convex/` and `scripts/`, and the tests, which use the component's shipped fake provider. With the local backend running, `bun run smoke` signs up and drives the component's real Hetzner adapter against the simulated Hetzner end to end (failover, booted, a lost answer, an IP kept through a delete, the sweep, adoption and the catalog), which the unit tests can't: they can't route the component's outbound calls to the app's own HTTP routes. It takes a few minutes, because it waits on the crons.

## The component

The demo uses [`@sayedhfatimi/convex-fleet`](https://www.npmjs.com/package/@sayedhfatimi/convex-fleet) `^0.4.0` from npm.

## Deploy

The site is a static Vite build served by a Cloudflare Worker (`convex-fleet-demo`, assets only: `wrangler.jsonc`), and Convex deploys with it. `.github/workflows/deploy.yml` runs `bunx convex deploy --cmd 'bun run build' --cmd-url-env-var-name VITE_CONVEX_URL`, so each deploy ships the backend first and builds the page against it, then `bunx wrangler deploy` uploads `dist/`. The production deployment needs `FLEET_ID`, `FAKE_PROVIDER_KEY` and the catalog variables set **before** the first deploy, which deploys the crons at once.

**Merging to `main` deploys to production at once** (once `AUTO_DEPLOY` is on), public from that build.

- **Trigger:** a push to `main` deploys only when the repository variable `AUTO_DEPLOY` is `true`; otherwise the run deploys nothing and says so in a warning. Running the workflow by hand from `main` always deploys.
- **Secrets:** `CONVEX_DEPLOY_KEY` (a production deploy key from the Convex dashboard) and `CLOUDFLARE_API_TOKEN` are secrets of the GitHub environment `cloudflare-production`, which admits only `main`. `CLOUDFLARE_ACCOUNT_ID` is a repository variable.
- **Preview:** `.github/workflows/preview.yml` (run by hand from `main`) builds against the production Convex URL (the repository variable `CONVEX_URL`) and uploads a version to `https://preview-convex-fleet-demo.sayedhfatimi.workers.dev/` without touching the live demo. It talks to production Convex, so sign-ups there are real.

`public/_headers` sets the security headers, and the build copies it into `dist/` (`src/headers.test.ts` checks them): `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and a Content Security Policy whose `connect-src` allows only the page itself and `*.convex.cloud`. The simulated Hetzner and the booted URL are server-side (`*.convex.site`), never called by the page.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
