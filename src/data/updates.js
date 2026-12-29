// Player-facing release notes shown on the home page, newest first. Titles and
// text are English keys for t(); add the French text to src/i18n/fr.json.
const UPDATES = [
  {
    date: '2026-12-26',
    title: 'Two new eras: a ship, and what it brings home',
    text: 'The Moon’s story continues after The Quiet Signal. In The Starward Passage a harbour of copper ribs and gold sails grows east of the crater, and New Hollow builds The Wayfarer to follow the stone’s star map. In The Returning Spring it comes home towing a garden, and Glasswater Vale fills with terraces, glass and green round one very old seed. Fifteen buildings, two moonstone monument sites, three new scenes, new letters and honours. Both eras open one after the other once The Quiet Signal is complete, and everything you built stays.',
  },
  {
    date: '2026-12-26',
    title: 'Starbridges and 84 new mine puzzles',
    text: 'The campaign now reaches level 690, with a new mechanic: starbridges. Match beside two linked rings to charge them, and a bridge of light opens across solid rock. Then send gems, bonuses, pearls and floatstones over it, whenever you like. Bridges return in later chapters, down three landings, to islands too small for a match and in the finale. The other new chapters mix what you know: an hourglass cavern you turn over, color locks that wait for a changing gem and a sealed sky you fall up into. Your stars and honours stay as they are. The museum still opens every replay; without it, replays return once you finish the new chapters. Moves stay unlimited.',
  },
  {
    date: '2026-11-17',
    title: 'Beyond New Hollow: two new eras on the Moon',
    text: 'New Hollow outgrows its first ring in New Hollow Rising: the crater widens, twelve new buildings rise on an outer ring, a little tram circles the new streets and the first Moon-born children walk to the Crater School. Five Moon buildings modernize, and Hollowborn Square adds a moonstone monument. Then, in The Quiet Signal, a black stone beyond the far rim starts to pulse, and a new neighbourhood grows round it to listen, understand and answer.',
  },
  {
    date: '2026-11-17',
    title: 'Commissions: your town asks, you choose',
    text: 'Five commissions open as your settlements grow: two in the valley and three on the Moon. Each arrives as a letter with three permanent choices. Fund it in five stages, build it with any completed puzzles, and watch residents use what you chose, from a story tree to a model rover track. Commissions are optional and never block progress, and the Commissioner honour counts them.',
  },
  {
    date: '2026-11-17',
    title: 'The crystal seams: 60 new mine puzzles',
    text: 'The campaign now reaches level 606. Trace twins copy your matches onto a second spot, Crossgrain crystals crack along one direction, and Chord crystals want several colours. New caverns shaped like an arrowhead and twin windows join them. Moves stay unlimited, and new honours celebrate the deepest seams.',
  },
  {
    date: '2026-11-17',
    title: 'A livelier valley in every era',
    text: 'Every era now brings its own villagers and animals, with Willowkin from the Canopy Age on, and homes, halls, shops and workshops each get a look of their own. Each era’s cinematic tours the works, and ordinary moves on the board feel snappier. Look out for a wandering raccoon and its Willowkin friend: find them for a reward.',
  },
  {
    date: '2026-11-04',
    title: 'The workshop and forge never stop',
    text: 'The Moonstone workshop and the forge now keep producing however long you wait to collect: moonstones and TNT simply pile up. Collecting TNT takes as much as your inventory holds and leaves the rest at the forge. In continuous play, the banner now shows the level’s workshop gems next to its coins. The museum offers the next unfinished level and an Unfinished filter, and the banner’s Next level button takes you straight there.',
  },
  {
    date: '2026-10-24',
    title: 'Moonstones to save, spend and show off',
    text: 'Moonstones are now saved: earn one per finished Moon building level. At levels 1/2/3, the Moonstone workshop makes 1/2/3 every three completed puzzles and stores up to 10/20/30; tap it to collect. Continuous play adds one puzzle of workshop progress per 300 gems, up to three per level over your town’s lifetime. Sell stones for 250 coins each, or build Moonrock Court on the Moon and Moonstone Garden in the valley for 20/30/40/50/60 moonstones per stage. Earthrise Plaza on the Moon uses coins. These monuments are optional and never needed to finish an era.',
  },
  {
    date: '2026-10-24',
    title: 'More life in New Hollow and beyond',
    text: 'New Hollow now shows scaffolding while you build and a hammer when each building is ready, just like the valley. Moon events play on the Moon. Build the optional Saucer Pad to watch a flying saucer land and take off. New Town Honours celebrate New Hollow, the Saucer Pad, moonstones earned, monuments and continuous play; continuous gems, fusions and cleared mine elements count toward their honours too. VIP visitors spend more the deeper you’ve mined, and town projects guide you through every era, including the Moon. Starting the game, returning from the mine and exploring the village feel smoother while your town syncs.',
  },
  {
    date: '2026-10-21',
    title: 'A friendlier start in the village',
    text: 'Every new town now has a short guided start: Ada points at the next thing to tap, from the first well to your first finished saloon. Frontier buildings all finish at level 3 with their full benefits, so the first era is quicker, and each of its two starter projects gives you a builder hammer. Monument upgrades take a single puzzle, and you can enter the mine by tapping anywhere on its buildings or hill.',
  },
  {
    date: '2026-10-21',
    title: 'The floating seam: 144 new mine puzzles',
    text: 'The campaign now reaches level 546. Lift floatstones to sky hatches, bend beams with lens mirrors, ride portals, break into sealed chambers and turn whole caverns upside down with moon locks and dials. Peridot and starmetal join the gems, and moves stay unlimited.',
  },
  {
    date: '2026-10-21',
    title: 'Twin Hollows: a new frontier on the Moon',
    text: 'Ride the ribbon to New Hollow and build a Moon settlement: settler domes, crater ice, a greenhouse lit by Earth and a Willowkin garden under glass. Back in the valley, a few homecoming landmarks light twin lanterns, Moon guests ride down the elevator, and visitors to your shared town can see your Moon too.',
  },
  {
    date: '2026-10-21',
    title: 'Three new eras: Skysail, Stargazer and Moonward',
    text: 'Raise sailcloth roofs and floating orchards, turn every street toward the stars, then build a space elevator beside the old mine. Cross the railway to the new Skyward quarter, and watch homestead lights appear on the Moon as you send up supplies.',
  },
  {
    date: '2026-10-21',
    title: 'Your data, your choice',
    text: 'Open the Mayor’s Office from Settings to see what we keep about you, download it, change your email or delete your account for good. Turn on private visits to sign guestbooks without your name, and read the new privacy notice from the home page.',
  },
  {
    date: '2026-10-06',
    title: 'Earn Town Honours',
    text: 'Earn bronze, silver and gold honours for mine puzzles, town milestones and visits between towns, then pick three for your showcase beside your town name. Player distinctions such as Alpha Player mark your time in Prospect Hollow.',
  },
  {
    date: '2026-10-06',
    title: 'Share your town in one tap',
    text: 'Your town cards and guestbook now show whether your town is shared, with a Share my town button wherever visitors come up. Find shared towns by name and keep your favourites with a star.',
  },
  {
    date: '2026-10-06',
    title: 'Easier to play, in town and in the mine',
    text: 'A new tab bar keeps the village, building, the mine and your story one tap away. Drag armory bonuses from the power bar onto the board, and finished obstacles now leave the board completely.',
  },
  {
    date: '2026-10-03',
    title: 'Canopy and Riverlight are here',
    text: 'Two new eras follow Tomorrow City: Canopy Age and Riverlight Age. Build six new landmarks, from a riverside tea house to a glowing pavilion, and meet garden wildlife and Willowkin neighbors.',
  },
  {
    date: '2026-10-03',
    title: 'A livelier, smoother town',
    text: 'Explore your growing town with less stutter as buildings change and clearer lettering on building signs. Villagers, birds and roaming wildlife keep the streets and gardens lively.',
  },
  {
    date: '2026-10-02',
    title: 'Go deeper: 30 new mine puzzles',
    text: 'The campaign now reaches level 402. Charge forge braziers, uncover fossils, chain mushroom bursts, release linked roots and guide pearls through underground funnels. Moves stay unlimited.',
  },
  {
    date: '2026-10-01',
    title: 'A jackpot even with full bonuses',
    text: 'When your powers and builder hammers are full, the jackpot reel now spins between small, regular and big coin purses. Keep collecting coins while you save your bonuses for later.',
  },
  {
    date: '2026-09-29',
    title: 'Welcome visitors to your town',
    text: 'Share your town, welcome live visitors and see who stopped by in the guestbook. Visit another mayor, find your character in their streets and collect saloon takings to help their town.',
  },
  {
    date: '2026-09-28',
    title: 'Explore Tomorrow City’s mine',
    text: 'Explore 48 puzzles across eight Tomorrow City chapters, levels 325–372. Nearby matches charge cores that release a free bonus gem among domes, maglev loops and solar terraces.',
  },
  {
    date: '2026-09-28',
    title: 'Your own home page',
    text: 'The game now opens at its own address, so this page stays one tap away with the latest news. Sign in with your email here to back up your town and keep up to three towns.',
  },
  {
    date: '2026-09-28',
    title: 'Live score in the mine',
    text: 'Follow your score, stars and chests while you play. Finish for one chest. Meet both the score and time targets for two.',
  },
  {
    date: '2026-09-28',
    title: 'A smoother village',
    text: 'The village no longer freezes after a trip to the mine and gets more of the screen on phones.',
  },
  {
    date: '2026-09-27',
    title: 'Safer saves across devices',
    text: 'When you play one town on two devices, both saves are kept so you can choose which one to continue.',
  },
];

export const latestUpdates = (count = 3) => UPDATES.slice(0, count);
