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
  unreachable. An SDK in the game page could also read saves and use the signed-in session.

## Why the ad needs its own origin

Playgama does not ask for a frame; its FAQ only says that games inside frames work. The game
needs one because a script has every right of the page that loads it, and an ad brings scripts
from Playgama and from advertisers:

- In the game page it could read every town saved in the browser. The session cookie itself is
  out of reach, but the script could call the signed-in API, which answers with the token
  needed to change or delete the account.
- Whatever it stores would sit among the game's own data, so a withdrawal would have to
  know each name to remove. On a host of its own, everything can go.
- The [documented methods](https://wiki.playgama.com/playgama-ad/integration/standalone-sdk)
  include none that cancels a request. Removing a frame ends its ad.

A frame on the game's own host changes nothing: it has the same rights. Adding
`sandbox="allow-scripts"` there would isolate it, but also refuse it cookies and storage, which
advertising scripts expect. A frame on its own subdomain is therefore the simplest arrangement
that isolates and can be expected to work. It is enough for the saves and the session: the
session cookie has the `__Host-` prefix, changes need the game's exact origin and token, and
the API trusts no other website. It remains the same site, so an ad could still set cookies for
all of `starbugstone.com`, including the blog. Only a separate domain name prevents that, so the
owner accepts this risk or chooses such a name.

Nothing of this is built. Three reviewers looked at it again in December 2026. All
three kept the separate origin and advised against writing the frame before the answers
below: a pretend SDK would prove our own messages, not whether a real ad fills, how long it
takes or what consent it needs.

## Before any real ad

Playgama's public [documentation](https://wiki.playgama.com/playgama-ad/integration/playgama-ad-mcp)
settles that a new account needs no AdSense or Google agreement, that its first tiers serve
non-personalised ads, that games inside frames are supported when visible and focused, and
that automatic interstitials exist only once Playgama enables them: they must stay off. Still open:

1. **The ad host exists.** Proposed: `breaks.preprod.prospecthollow.starbugstone.com`, then
   `breaks.prospecthollow.starbugstone.com`. Each needs its own empty folder outside the
   game's, a certificate, its own Playgama registration and `/ads.txt`, and no login, API or
   other content. Playgama says to register every host that requests ads, and does not say
   whether that is the frame's host or the page around it.
2. **Consent has a mechanism.** See below.
3. **The disclosure is complete.** [Privacy text for real ads](ad-privacy.md) lists the blanks.
   Its text, `NOTICE_VERSION` and a storage scope for real choices change together.
4. **A real ad fills and closes** in a frame on another origin, checked by a person on preprod.
   Preprod can show real, paid ads, so automated tests never do this.
5. **A legal check** covers the audience, the consent record and the transfers to the United
   Arab Emirates and the United States.
6. **The owner approves the release.**

### Consent

The Off, On and Ask each time setting is a preference about the game. It is not by itself
consent to Playgama's cookies and data use, and "non-personalised" does not mean free of
trackers. Consent must come before the first request to Playgama, which is what its own
[guide](https://playgama.com/blog/business-faqs/do-i-need-a-gdpr-consent-banner/) asks. The
documented SDK methods take no consent argument.

- **IAB consent tools (TCF).** Playgama is not in the vendor list (version 190, 17 December 2026) and [Prebid's page](https://docs.prebid.org/dev-docs/bidders/playgama.html) says it has
  no number there. Such a tool can therefore not record a choice about Playgama as a listed vendor.
- **Complianz**, used by the blog, [does not cover](https://complianz.io/cross-domain-cookie-consent)
  subdomains outside its WordPress installation. Other tools need a new account or site.
- **A consent screen in the game.** The publisher terms (5.4) accept "equivalent mechanisms
  when applicable" to a consent tool. Whether this is one is for Playgama to say, and whether it is
  valid consent is for a legal check.

Any outside consent platform is itself a script with the rights of its page. It therefore
belongs on the ad host, in the frame, never in the game page: its window opens there, and the game
hears only yes or no. The game's saves then stay out of its reach too, and its storage is cleared
with the rest of that host. Night Shift, our other game, plans the same arrangement, with its own hosts.

The question for Playgama: _for players in the EEA on the Starter tier, do you accept our own
recorded opt-in, without a TCF string, as the "equivalent mechanism" of 5.4? If so, how must
we pass it to SDK v0.3, and which recipients, cookies and retention periods must we name?_

### What the frame must do

- Game side: create the frame only after consent and the existing limits; `sandbox` with
  `allow-scripts`, `allow-same-origin` and, for clicks on an ad, `allow-popups` and
  `allow-popups-to-escape-sandbox`, never top navigation; `referrerpolicy="origin"`, because
  the game otherwise hides its address from the frame; accept messages only from that window and
  exact origin, for that request.
- Rework the loading step first. Today the ad's dialog opens only when an ad is ready, which
  leaves a frame inside it without a size, while Playgama wants it visible and focused; and
  moving a frame reloads it. `LOAD_LIMIT` is three seconds, for the frame,
  the SDK, `init()` and the ad together. Measure it, and do not load
  anything before the notice ends to save time.
- Ready and show are separate: the game rechecks consent, limits and visibility, counts the
  ad, then lets it show. Every ending of today's break still removes the frame.
- The game's Close button stays outside the frame. Escape cannot be caught while the ad has
  focus.
- The ad host allows only the game to frame it. Withdrawal removes the frame, then opens the
  host's own page to clear that host's storage and the cookies scripts can reach. The game's
  storage is never touched. `Clear-Site-Data: "cookies"` is not usable: it would clear every
  `starbugstone.com` cookie. What was already sent cannot be recalled.
- Tests use a pretend SDK on two local origins, without network.

### Domains and ads.txt

Each host serves its own `/ads.txt` as plain text with this line:

```text
playgama.com, p_ec3f24d8-b7b1-4f3d-940e-56b2b819d71d, DIRECT
```

- Production: `prospecthollow.starbugstone.com`, from the next release to `main`.
- Preprod: `preprod.prospecthollow.starbugstone.com`. The preview itself needs no registration.
- Each ad host above, once it exists.

Crawlers find a subdomain's file through the root domain. `https://starbugstone.com/ads.txt`
therefore needs these lines next to its existing Google line, which stays as it is:

```text
subdomain=prospecthollow.starbugstone.com
subdomain=preprod.prospecthollow.starbugstone.com
```

Add one such line for each ad host when it is created.

## Turning it off

Tester: choose Off in the preview. Everyone: revert the change; no save, database or
server setting depends on it. The leftover local storage entries are ignored and hold only
a choice and the times of recent pretend ads. Do not clear the site's storage to remove them: it also
holds signed-out towns.
