# Production automatic deployment

Production uses `https://prospecthollow.starbugstone.com` on the same o2switch account as preprod. It has its own deployment root, Git checkout, database, secrets and cron entry. The shared controller fetches only the configured branch and requires successful **push** CI for that branch's current exact commit:

| Target     | Branch    | Domain                                    | Deployment root                                     |
| ---------- | --------- | ----------------------------------------- | --------------------------------------------------- |
| Preprod    | `develop` | `preprod.prospecthollow.starbugstone.com` | `/home/CPANEL_USER/apps/prospect-hollow-preprod`    |
| Production | `main`    | `prospecthollow.starbugstone.com`         | `/home/CPANEL_USER/apps/prospect-hollow-production` |

Both use `.github/workflows/quality.yml`. A successful `main` run cannot authorize preprod, and a successful `develop` run cannot authorize production, even if both branches point to the same SHA. Other branches, pull-request runs, failed/in-progress runs and stale commits cannot authorize either target. GitHub runs validation; independent host cron jobs poll for eligible commits. There is no GitHub job that uploads or deploys to both sites.

## Install the production target

These changes prepare the repository only. They do not configure the host, enable polling, change DNS or disconnect existing hosting integrations.

1. Merge the reviewed deployment setup and application changes into `main` and wait for its full `quality.yml` **push** run to pass. The production installer must be available in that checkout. Merely pushing to `main` before host setup does not create a production deployment.
2. Follow the PHP, database, SMTP and HTTPS requirements in [hosting](hosting.md). Create a separate production database/user, independent `APP_SECRET` and production application credentials. Do not point production at the preprod database. For private Git access, use a read-only deploy key with GitHub's host fingerprint verified; the API token needs repository Actions read access.
3. Clone/connect a **separate** repository checkout at `/home/CPANEL_USER/repositories/prospect-hollow-production` and check out `main`. Do not share preprod's checkout: Git fetch updates `FETCH_HEAD`, and the two cron jobs have independent locks.
4. Install the reviewed controller and hooks, replacing the account and PHP paths:

   ```bash
   production_checkout=/home/CPANEL_USER/repositories/prospect-hollow-production
   production_root=/home/CPANEL_USER/apps/prospect-hollow-production
   project_php=/ABSOLUTE/PATH/TO/php
   bash "$production_checkout/scripts/o2switch/install-production.sh" "$production_root" "$project_php"
   ```

   A fresh installation has polling disabled. Reinstallation preserves configuration, secrets and enable state; pause polling before updating installed controls. The installer refuses an existing configuration with a different root, repository, branch, workflow or URL, including a preprod installation.

5. Complete `control/config.json`: verify the separate `repository_path`, PHP/Composer/Node paths and optional SSH key. Keep `branch=main`, `workflow=quality.yml`, `url=https://prospecthollow.starbugstone.com`, `profile=custom`, `health_mode=symfony`, the installed hook paths and `report_github=false`. Privately edit `shared/.env.local` with production credentials and `APP_ORIGIN=https://prospecthollow.starbugstone.com`; place the API token in `shared/github-token`. Keep secrets mode `600`.
6. Configure the production domain's document root as **`/home/CPANEL_USER/apps/prospect-hollow-production/current/public`**, with HTTPS and the server settings from the hosting guide. Preprod keeps its own `current/public`. Arrange the domain's move from Vercel to o2switch. The controller verifies the release through the configured public HTTPS URL, so activation requires that URL to reach this installation; while it still reaches Vercel, readiness cannot verify the new release. Plan this cutover and keep the previous hosting available until the new site is verified.
7. Run one verified manual deployment after `main` push CI succeeds:

   ```bash
   "$project_php" "$production_root/control/deploy.php" "$production_root/control/config.json" check
   bash "$production_root/control/run.sh" "$project_php" deploy
   "$project_php" "$production_root/control/deploy.php" "$production_root/control/config.json" status
   ```

   Check the homepage, email sign-in, account saves and recovery. `/api/health?check=...` must return `{"status":"ok"}` and an `X-Release-Id` matching the production `current` release. Inspect `logs/cron.log` if activation fails.

8. Enable polling and print the production cron command:

   ```bash
   "$project_php" "$production_root/control/deploy.php" "$production_root/control/config.json" enable
   printf '/bin/bash %s/control/run.sh %s poll\n' "$production_root" "$project_php"
   ```

   Add the printed expanded absolute command to cPanel **every minute**, alongside the separate preprod cron entry. Future pushes to `main` become eligible for production only after successful CI. Pushes to `develop` continue to update preprod only. Verify the first automatic update through production status, its private log and its release header.

## Retire previous integrations

`vercel.json` disables Vercel Git deployments; it is on `main` as well as `develop`. Repository configuration does not disconnect the Vercel project or change DNS. At cutover, verify/disconnect the old project's Git integration and move the domain in the hosting dashboards.

Cloudflare deployment is also being retired. GitHub reported a successful **Cloudflare Pages** check for `main` commit `7080ac7` during setup, linked to the [`crystal-cascade` Pages project](https://dash.cloudflare.com/a8bb586d4fefc149479de44f9a0bf1c4/pages/view/crystal-cascade/settings). The repository has no Cloudflare workflow or configuration to remove. In [GitHub installed applications](https://github.com/settings/installations), configure **Cloudflare Workers and Pages** and remove `Starbugstone/Prospect-Hollow` from its repository access. Keep access to unrelated repositories unchanged. Per the [Cloudflare removal guide](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/), this stops new builds while existing deployments remain hosted. This external disconnection is still pending: no Cloudflare credentials or authenticated browser session were available during repository preparation.

The old Azure workflow was disabled in GitHub when inspected, and its workflow file is gone from `main` and `develop`. External settings are not controlled by the o2switch installer, so verify the remaining integrations in their dashboards.

## Maintenance and regression checks

The stale-release grace applies to the exact release active before a switch,
including a cached HTTP 503 after migrations. It defaults to 150 seconds and only
ends successfully when the new release ID returns HTTP 200 and `{"status":"ok"}`.
Unhealthy new code and unidentified or unrelated releases retain the short failure
window. See [the preprod readiness contract](preprod.md#build-and-verification).

Install controller updates separately on preprod and production: disable polling
for the target, wait for any running deployment to finish, update that target's
checkout to a reviewed commit containing the fix, then rerun its matching
`install-preprod.sh` or `install-production.sh` with the existing root and PHP path.
Use the target's `check` and `status` commands before re-enabling polling. The
installers preserve configuration, secrets and release history. Normal game
deployments leave the installed `control/` files in place.

Use the shared controller's `disable`, `status`, `retry` and `rollback RELEASE_ID` commands with the **production** config path. While another command holds the deployment lock, each of them exits nonzero and changes nothing, so run it again once that command has finished; only the cron `poll` exits 0 when it skips. Rollback disables polling for that target. Its releases, locks, state and logs are independent of preprod. Database migrations are not reversed by code rollback; because they are [additive](hosting.md), the earlier release passes its health check on the migrated database. Rolling back also keeps the earlier release's reads correct: data it does not know never enters a table it reads. Release 1.3.0 keeps the wandering pair's finds in `hidden_finds` (migration 26) because release 1.2 reads every `helmet_finds` row as a space-helmet find. Rolled back to 1.2, the game sees only astronaut finds; wanderer finds wait in their own table and count again after the upgrade. `backend/tests/visitors.php` checks that `helmet_finds` holds no other kind. Maintain independent database backups.

### Rolling back past a new save format

`SAVE_SCHEMA_VERSION` (`src/data/saveFormat.js`) rises whenever a release adds levels, eras or
other content that an older build would misread. The new build writes that format with the **first
save of any town**, not only once a player reaches the new content: a town at level 12 is
written in format 6 as soon as the 690-level build stores anything.

Rolling the code back therefore does **not** give those players their saving back:

- The older build opens such a town read-only and says that the save needs a newer version. The
  **stored** save keeps every byte, on the device and in the account. An unfinished puzzle is
  kept beside the save on its own device only; it is never uploaded.
  Nothing is stored or uploaded from that window, so whatever is played in it is gone when it
  closes: tell players to look around but not to play on until the repair is out.
- A newer build that is still open keeps saving on its device, but the older server refuses its
  uploads with `save_format_unsupported`. An older format sent over a town that is already newer
  in the account is refused separately with `save_rules_unsupported`, except for the restore of a
  save the server itself knows.
- It affects everyone who opened the newer build, on every device that has synced since.
- Never edit the format number of saves, in browsers or in the database, to unlock them. The
  older build would then drop records and boards it does not know.

**Repair forward.** Keep the newer format in the build that replaces a bad release:

1. Revert or fix the faulty change on top of the released commit, leaving `SAVE_SCHEMA_VERSION`,
   the level and era data and the exported save rules as they are. Release that build.
2. If the fault is in the new content itself, keep its levels and switch off the part that
   fails. Records that point at it stay valid.
3. Use `rollback RELEASE_ID` past a format change only to stop active damage, for as long as the
   forward build takes.

Once the repair is live, a device saves again as soon as it loads that build, with two cases that
still need the player:

- A window of the old build that is still open may hold the town. Up to format 5 it does not give a
  read-only town back through **Play here instead**, so it has to be closed.
- An upload the rolled-back server refused is not sent again by itself; it waits for **Retry cloud
  saving**. When the account copy did not change meanwhile, the retry sends everything played on
  the device.

When another device saved to the account first, no retry is needed: the newer account copy settles
the refused upload when it loads. This device's version is then kept as a backup that the player
can open under **Compare saves**. Earned honours are combined; everything else comes from the copy
that loads, or from the backup if the player picks it.

**New levels need a higher format in the same release.** Then a build that does not know them opens
such a town read-only and cannot drop their records; the build in production since 1.3.0
(format 5) already does this. The 607–690 release raises the format to 7. #122 is a second
safeguard, for a release that adds levels and keeps the format: that one needs #122 in players'
builds first. A higher format alone does not protect what is played in a tab that stays open: see
the next section for what has to be live first. Before a release that raises the format, run
`testing/browser/mixed-builds.cjs` with a build of the live commit and one of the release. It
replays the upgrade, a stale tab, a second device with progress it could not upload, the rollback
with an unfinished puzzle and the repair, for signed-out and signed-in towns:

```bash
docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e PH_OLD_DIST=/old -e PH_NEW_DIST=/new \
  -v /path/to/live/dist:/old:ro -v "$PWD/dist":/new:ro -v "$PWD":/app -w /app \
  mcr.microsoft.com/playwright:v1.55.0-noble sh -c \
  'npm i --no-save --silent --prefix /tmp/pw playwright@1.55.0 && PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright node testing/browser/mixed-builds.cjs'
```

### Tabs left open across a release that raises the save format

A tab keeps the build it was opened with. When it meets a town that a newer format saved, it opens
that town read-only: the newer town cannot be overwritten, but up to 1.3.0 a puzzle could still be
won there, and that win was stored nowhere, so no later release can bring it back.

From 1.3.1 a tab loads the new build by itself instead. It reloads once, never during a puzzle, and
starts no puzzle on a town it knows to be newer. If the reload brings the same build back (a
rollback), the town stays open to look at. Before a puzzle the tab asks the cloud for a newer save,
for at most three seconds; offline or on a slow connection the puzzle starts anyway. A win made
before the tab knew of the newer town cannot join that town in 1.3.1. It becomes a backup on that
device, and the newer town loads only once that backup is stored. 1.4.0 then adds the backup's wins
to the town ([Wins of a replaced save](browser-saving.md#wins-of-a-replaced-save)).

**So 1.3.1 has to be live before a release that raises the format** (1.4.0 raises it from 5 to 7).
Only a tab opened or reloaded since then runs it; give players a few days between both releases.
`testing/newer-town.test.js` covers the behavior.

CI runs the existing controller/readiness tests, both target installers and `tests/o2switch/branch-routing-test.php`. The routing test checks both directions with identical SHAs, rejects unrelated branches and invalid CI, and verifies successful activation stays inside the selected target's releases. Installer tests cover isolated paths/checkouts, disabled initial polling, secret/configuration preservation and rejection before any control replacement when an installer is pointed at the other target.
