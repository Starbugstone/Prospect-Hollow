# Ad breaks between puzzles

No player sees an ad. The game contains the rules, the player's choice and a pretend ad
for testers on preprod. It contains no advertising SDK and no address of one, and the page
security policy refuses third-party scripts. Turning real ads on is a separate change and
a separate release decision, listed under [Before any real ad](#before-any-real-ad).

## What a player would get

- Ads are off until the player allows them. A card low on one quiet results screen asks
  once, with two equal buttons. Refusing, or leaving the card after seeing it, is final:
  the game never asks again.
- Settings → **Ads between puzzles** offers Off, On and Ask each time, at any moment. The
  game, coins, rewards and progress are identical in all three.
- **On** shows "Ad break in 5 s" with Skip. Any tap, key or scroll on the results skips it
  and still does what it was meant to do, so Continue mining never waits. Escape only skips, or
  leaves the results if the browser insists on closing them.
  Touching the results before the notice appears cancels it.
- **Ask each time** has no countdown: nothing opens unless the player chooses it.
- The ad covers the results in its own dialog, with a Close button that is always there.

Ads are requested only when the notice ends, never in advance, and given up after three
seconds. Leaving the screen, hiding the tab, withdrawing in another tab or a failure to
save the count all end the break, even an open ad, and an answer that arrives later is
ignored.

### Limits

`BREAK_LIMITS` in `src/services/breakRules.js` owns the numbers.

| Limit               | Value                                                   |
| ------------------- | ------------------------------------------------------- |
| First possible ad   | After 12 different completed levels                     |
| Turn                | Every third quiet result of a visit                     |
| Gap                 | 12 minutes                                              |
| Per visit, per day  | 2 per page visit, 4 in any 24 hours                     |
| After a skip        | Nothing for 30 minutes                                  |
| Length of agreement | 180 days, or until the notice changes; refusals persist |

A result is quiet when this page's own win ended with nothing waiting: no tutorial,
chapter reward, building or monument to unveil, era transition, story scene, or
bandit event about to start. Replays, restored results, read-only and visited towns, and
offline play never qualify. The rules are `quietResult` and `wonHere` in `src/App.vue`.

## Code

| File                           | Role                                                                    |
| ------------------------------ | ----------------------------------------------------------------------- |
| `src/services/puzzleBreaks.js` | Where the preview may run, its tab settings, and loading its chunk      |
| `src/services/breakRules.js`   | Quiet results, choice, limits and other tabs                            |
| `src/services/breakSession.js` | One break: notice, loading, showing, done. Its invariants head the file |
| `src/services/breakPreview.js` | The pretend provider; it has no address                                 |
| `src/components/breaks/`       | Card, notice, ad dialog, Settings rows and their French text, one chunk |
| `src/data/breakNotice.js`      | The disclosure text                                                     |
| `public/ads.txt`               | The seller declaration served at the site root                          |

Names say "break" because ad blockers hide elements and files named after ads. Only an
exact preprod host or a development server downloads the chunk.

The choice and the count live in `prospect-break-choice-preview` and
`prospect-break-pace-preview` in local storage, and the preview settings in
`prospect-break-preview` in session storage. None of them is ever part of a save, its
backup file or cloud sync. The player's own "This device only" data download lists the
choice and the count, like everything else in local storage. `preview` in the names
keeps a tester's agreement from ever counting as agreement to real ads.

## Try it on preprod

1. Open `https://preprod.prospecthollow.starbugstone.com/play` in a town past level 12.
2. More → Settings → More options → **Ad break preview**: choose what the pretend ad does,
   and tick "After every puzzle, without waiting" to ignore the limits.
3. Win a puzzle. The first quiet result shows the card. Then change the choice in Settings.

The preview lasts for that tab. The public site has neither the option nor its code.

## Checks

`testing/puzzle-breaks.test.js` covers the hosts, limits, choice, wording in both
languages, quiet results and every order of six events. The browser journeys play the
packaged app under its real security headers, with every address outside it unreachable:

```bash
docker build --target runtime -t prospect-hollow-breaks .
docker network create breaks-net
docker run -d --rm --name breaks-db --network breaks-net --network-alias db \
  -e POSTGRES_USER=cascade -e POSTGRES_PASSWORD=test -e POSTGRES_DB=cascade postgres:17-bookworm
docker run -d --rm --name breaks-mail --network breaks-net --network-alias mail \
  -p 127.0.0.1:8196:8025 axllent/mailpit:v1.27
docker run -d --rm --name breaks-app --network breaks-net -p 127.0.0.1:8193:80 \
  -e APP_SECRET=local-only-breaks-secret-1234567890abcdef \
  -e APP_ORIGIN=https://preprod.prospecthollow.starbugstone.com \
  -e TRUSTED_PROXIES="$(docker network inspect breaks-net --format '{{(index .IPAM.Config 0).Subnet}}')" \
  -e DATABASE_URL=postgresql://cascade:test@db:5432/cascade \
  -e MAILER_DSN=smtp://mail:1025 -e MAIL_FROM=village@localhost.test prospect-hollow-breaks
docker exec breaks-app php bin/migrate.php
docker run --rm --init --network host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e PH_BREAKS_MAIL=http://127.0.0.1:8196 -v "$PWD":/app -w /app \
  mcr.microsoft.com/playwright:v1.55.0-noble sh -c \
  'npm i --no-save --silent --prefix /tmp/pw playwright@1.55.0 &&
   PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright node testing/browser/puzzle-breaks.cjs'
docker stop breaks-app breaks-mail breaks-db && docker network rm breaks-net
```

Name journeys after the script to run some of them: `public`, `refuse`, `allowed`,
`keyboard`, `narrow`, `calm`, `paced`, `failures`, `withdrawal`, `account`. Screenshots go to
`output/playwright/puzzle-breaks/`. Automated checks never contact an ad network.

## Why this design

Three independent reviewers compared five placements in December 2026: a voluntary card,
an ad on returning to the village, an ad on Continue mining, a skippable notice, and an
entry in Settings or the town. All refused the two that sit on a button the player is
about to press. Two of three preferred a standing choice with a skippable notice; the
third preferred a card each time, because a countdown may surprise someone still reading.
**Ask each time** answers that objection.

Two findings shaped it further:

- Google's [publisher policy](https://support.google.com/publisherpolicies/answer/48182)
  bars asking people to view ads outside rewarded formats, and names "support us" as an
  example. The wording therefore describes a setting and never makes a request.
- The results screen is a modal dialog, which makes anything a page-level SDK draws
  unreachable. An SDK in the game page could also read saves and the signed-in session.

## Before any real ad

All reviewers required the SDK to run in a frame on a separate origin, never in the game
page. The game would add a provider for `createBreakSession` that opens the frame after
agreement and removes it when `signal` aborts, and one `frame-src` address to the page
policy. The results of these questions decide whether that is possible:

1. Playgama confirms in writing that this flow and wording are allowed, and that its SDK
   may run in a frame on its own ad domain, including which domain needs registering.
2. Automatic web interstitials (navigation, return, inactivity) are confirmed off for the
   account. They are set by Playgama, not by the game.
3. Playgama supplies the current list of partners, purposes and retention periods. The
   disclosure must name them before asking for agreement. Its public data agreement gives
   only types of recipient and no period.
4. Playgama documents how its SDK receives refusal and agreement, or which certified
   consent tool it needs. Its publisher terms (5.4) make the game responsible for sending
   those signals and keeping consent records, yet its public documentation gives no
   consent interface.
5. The audience, the content rules and the transfers to the United Arab Emirates and the
   United States pass a legal check.
6. The privacy page, which truthfully says there are no ads today, takes the text drafted
   in [Privacy text for real ads](ad-privacy.md) in both languages, `NOTICE_VERSION` is
   raised, and real choices use their own storage scope.
7. The domains below are registered and serve their declaration.
8. The owner approves the release. Real ads are never used in automated tests.

### Domains and ads.txt

Each host serves its own `/ads.txt` as plain text with this line:

```text
playgama.com, p_ec3f24d8-b7b1-4f3d-940e-56b2b819d71d, DIRECT
```

- Production: `prospecthollow.starbugstone.com`.
- Preprod: `preprod.prospecthollow.starbugstone.com`, only if real ads are ever tried
  there. The preview needs no registration.

Crawlers find a subdomain's file through the root domain. `https://starbugstone.com/ads.txt`
therefore needs these lines next to its existing Google line, which stays as it is:

```text
subdomain=prospecthollow.starbugstone.com
subdomain=preprod.prospecthollow.starbugstone.com
```

## Turning it off

Tester: choose Off in the preview. Everyone: revert the change; no save, database or
server setting depends on it. The leftover local storage entries are ignored and hold only
a choice and the times of recent pretend ads. Do not clear the site's storage to remove them: it also
holds signed-out towns.
