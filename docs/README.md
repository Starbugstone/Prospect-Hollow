# Documentation

Current content: **690 puzzles, 115 six-level chapters and 17 playable eras**
(reviewed 17 November 2026). The runtime definitions in `src/data/campaign.js` and
`src/data/eras.js` own those catalogs. Mine progression and town-era advancement
are independent; puzzle moves remain unlimited.

## Gameplay and content

- [Town gameplay](town-demo.md): construction, services, rewards, replay and continuous play.
- [Settlement eras](settlement-eras.md): era order, advancement and disposable test saves.
- [Star ratings](star-ratings.md): score and cascade requirements, calibration and regression checks.
- [Tomorrow City mines, 325–372](tomorrow-levels.md): charge cores and eight chapters.
- [Deeper mines, 373–402](deep-mine-levels.md): braziers, fossils, spores, roots and pearl funnels.
- [The floating seam, 403–546](hollow-mine-levels.md): lenses, phase seals, portal pads,
  gravity and floatstones, including the latest mechanic videos.
- [Crystal seams, 547–606](crystal-seam-levels.md): trace twins, crossgrain and chord crystals,
  two new shapes and ten chapters of new pairings.
- [The way to First light, 607–690](starway-levels.md): fourteen chapters with starbridges and new pairings, their
  calibration and what returning players keep.
- [Town Honours](honours.md): permanent ranks, extension rules and measured goals.
- [Combined economy balance](economy-balance.md): mining, town income, moonstones and honours pacing.
- [Moonstones](moonstones.md): the saved Moon resource, workshop production, sales and monuments.
- [VIP economy](vip-economy.md): VIP purchases in the valley and on the Moon, and their measurements.
- [Town personalisation](town-personalisation.md): crest, distinctions and monuments.

## Architecture and artwork

- [Era architecture](era-architecture.md): shared definitions, capabilities, renderers and lifecycles.
- [Era visual guide](wiki/Era-Visual-Guide.md): current art references and reproducible review exports.
- [Tomorrow City gallery](tomorrow-city-gallery.md): rounded buildings and transport.
- [Later eras](future-eras.md): Skysail, Stargazer, Moonward and Twin Hollows.
- [Construction in New Hollow](moon-construction.md): the Moon's shared build flow,
  worksites, settlers and VIP visitors.
- [Town visual coherence review](town-visual-coherence-review.md): the October 2026
  15-era visual audit and its maintained follow-ups.
- [Airport art](airport-art.md): layout, aircraft animation and verification.
- [Rendering performance log](town-rendering-performance-log.md): dated measurements and rendering changes.

## Accounts and operations

- [Local installation and hosting](backend/hosting.md), [preproduction](backend/preprod.md)
  and [production](backend/production.md).
- [Browser saves](backend/browser-saving.md), [save durability](backend/save-durability.md),
  [integrity](backend/save-integrity.md) and [validation](backend/validation.md).
- [Ad breaks](ad-breaks.md): the default-off design, the preprod preview and what real ads need first,
  with the drafted [privacy text](ad-privacy.md).
- [Security](backend/security.md), [privacy](backend/privacy.md), [administration](backend/admin.md)
  and [shared-town visits](backend/visitors.md).
- [API contract](backend/openapi.yaml).

## Contributor references

- [Development workflow](development-workflow.md): acceptance checks, replaying puzzle failures,
  prevention of recurring bugs, state models and performance budgets.
- [Gameplay verification map](../.agents/skills/verify-prospect-hollow/SKILL.md):
  isolated Docker startup, doctor, browser journeys and retained evidence.
- [Contributor rules](../AGENTS.md) and [developer scripts](../scripts/README.md).
- [Workspace maintenance](workspace-maintenance.md): disposable files, worktrees and image retention.
- [Historical records](history/README.md): completed plans, retired prototypes and earlier reviews.
  Their measurements describe the revision being reviewed, rather than today's campaign.
