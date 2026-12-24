# Privacy text for real ads

A draft, not published. `/privacy` says today that the game shows no ads, which is true.
This text replaces that in the same release that turns real ads on, after the conditions in
[Ad breaks](ad-breaks.md#before-any-real-ad) are met. It must not go live with a **[blank]**
left in it, and someone qualified should check it first.

## What is known and what is missing

Read on 24 December 2026 from Playgama's
[data protection agreement](https://playgama.com/publisher-dpa) (updated 27 November 2026),
[publisher terms](https://playgama.com/publisher-terms) and
[privacy policy](https://playgama.com/confidential), its
[FAQ](https://wiki.playgama.com/playgama-ad/integration/playgama-ad-mcp#consent-and-ad-categories)
and [announcement](https://playgama.com/blog/main/playgama-opens-its-ad-network-to-any-game-site-and-lets-owners-manage-it-from-their-ai-assistant/).

| Point          | What is known                                                                                                                                                           | Still needed                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Who            | LeadToChanges L.L.C-FZ, Dubai. It and the game each answer separately for their own use (DPA 2.1, annex 1)                                                              | —                                                               |
| Data           | IP address, browser and device, page address, country and city, consent signals, ad views and clicks, and an advertising profile "where applicable"                     | —                                                               |
| Purposes       | Auctions, serving, profiles and personalised ads, sending requests to bidders, measurement, improving its own systems. The first tiers serve non-personalised ads (FAQ) | Which purposes remain without personalisation                   |
| Recipients     | First tier: ads from Playgama's own platform (announcement of 11 December). DPA: "Demand partners, bidders, SSPs/DSPs/ad exchanges and service providers"               | **The names, or confirmation that there are none on this tier** |
| Other services | Not described, for example against fraud or robots                                                                                                                      | **Each one, its role and retention**                            |
| Kept           | "Only for as long as necessary"                                                                                                                                         | **A period, or how it is decided**                              |
| Outside EU     | United Arab Emirates and United States, with a transfer mechanism such as standard contractual clauses "where required"                                                 | **Which mechanism is used** (DPA 11.4: on request)              |
| Consent        | The game collects it, records it and sends it with each request, through a consent tool, IAB TCF "or equivalent mechanisms when applicable" (terms 5.4)                 | **[What it accepts](ad-breaks.md#consent)**                     |
| Device access  | Prebid's page: the cookie `_pgid`, 90 days. Nothing for the SDK                                                                                                         | **The complete list, with lifetimes**                           |

Playgama must hear 15 business days before a game becomes child-directed (terms 5.6).

## Decisions for the owner

- **Personalised ads or not.** The draft says they are not, as Playgama's FAQ does for the
  first tiers. That ends if the account ever moves to Google's programme (MCM), which would
  need a new notice and new consent.
- **Players under 15.** The draft tells them to leave ads off, because in France agreement
  under 15 also needs a parent. The game does not ask anyone's age.

## Changes to make together

1. In `src/data/privacy.js`, replace the summary line and the `ads` section, amend `storage`
   and `age` as below, and raise `PRIVACY_UPDATED`. Put the French in `src/i18n/fr.json`.
2. Align `src/data/breakNotice.js`. It does not mention the page address, the approximate
   location or Playgama improving its own systems, and it mentions fraud detection, which
   the agreement does not list. Then raise `NOTICE_VERSION`.
3. Link the choice card and Settings to this section, so the partner list can be read before
   choosing.
4. Update the check in `testing/puzzle-breaks.test.js` that holds the page to "no ads".

## English

**Summary line**

> Ads are off unless you allow them. No analytics, and your account and towns are never
> sold or shared for marketing.

**Ads**

> Ads are off until you allow them in the game. You can change your mind at any time in
> Settings → Ads between puzzles. The game and its rewards are the same either way.
>
> If you allow ads, Playgama (LeadToChanges L.L.C-FZ, Dubai) and the partners listed below
> receive your IP address, your browser and device type, the address of the page, your
> approximate location (country and city), your choice about ads, and which ads you saw or
> clicked. They never receive your email address, your towns or your saves.
>
> They use this to choose, show and measure ads, and Playgama also uses it to improve its
> own service. The ads are not based on a profile of you. The legal basis for showing ads is
> your consent. **[Blank: Playgama's basis for improving its service, once confirmed.]**
>
> Some of this data goes to the United Arab Emirates and the United States, protected by
> **[blank: transfer mechanism]**.
>
> Partners, and how long each keeps the data: **[blank: name, purpose, period and privacy
> notice of each partner]**.
>
> Permission lasts 6 months, then ads stop until you choose again. Withdrawing it stops ads
> at once but does not erase what these companies already received. To have that erased,
> write to them, for Playgama at support@playgama.com, or to us and we will pass it on.

**Cookies and storage on your device**, added

> If you allow ads, Playgama and its partners may also store or read data on this device:
> **[blank: names, purposes and lifetimes]**.
> Nothing of theirs loads before you agree.

**Children**, added

> If you are under 15, leave ads off unless a parent or guardian agrees with you.

## Français

**Ligne du résumé**

> Les publicités sont désactivées sauf si vous les acceptez. Pas de mesure d’audience, et
> votre compte et vos villes ne sont jamais vendus ni partagés à des fins commerciales.

**Publicité**

> Les publicités sont désactivées tant que vous ne les avez pas acceptées dans le jeu. Vous
> pouvez changer d’avis à tout moment dans les Réglages. Le jeu et ses récompenses sont les
> mêmes dans les deux cas.
>
> Si vous acceptez les publicités, Playgama (LeadToChanges L.L.C-FZ, Dubaï) et les
> partenaires indiqués ci-dessous reçoivent votre adresse IP, le type de votre navigateur et
> de votre appareil, l’adresse de la page, votre position approximative (pays et ville),
> votre choix concernant les publicités, et les publicités que vous avez vues ou sur
> lesquelles vous avez cliqué. Ils ne reçoivent jamais votre adresse e-mail, vos villes ni
> vos sauvegardes.
>
> Ils s’en servent pour choisir, afficher et mesurer les publicités, et Playgama aussi pour
> améliorer son propre service. Les publicités ne reposent pas sur un profil de vous. La base
> légale de l’affichage des publicités est votre consentement. **[À compléter : la base
> retenue par Playgama pour améliorer son service, une fois confirmée.]**
>
> Certaines de ces données sont transférées aux Émirats arabes unis et aux États-Unis,
> protégées par **[à compléter : mécanisme de transfert]**.
>
> Partenaires, et durée de conservation chez chacun : **[à compléter : nom, finalité, durée
> et politique de confidentialité de chaque partenaire]**.
>
> Votre accord dure 6 mois, puis les publicités s’arrêtent jusqu’à un nouveau choix. Le
> retirer arrête aussitôt les publicités, mais n’efface pas ce que ces sociétés ont déjà
> reçu. Pour le faire effacer, écrivez-leur, à support@playgama.com pour Playgama, ou
> écrivez-nous et nous transmettrons.

**Cookies et stockage sur votre appareil**, ajout

> Si vous acceptez les publicités, Playgama et ses partenaires peuvent aussi enregistrer ou
> lire des données sur cet appareil : **[à compléter : noms, finalités et durées]**. Rien ne
> vient d’eux avant votre accord.

**Enfants**, ajout

> Si vous avez moins de 15 ans, laissez les publicités désactivées, sauf accord d’un parent
> ou tuteur.
