// What a player reads before choosing about ad breaks. English keys for t(), with the
// French in src/components/breaks/fr.json. Changing the meaning raises NOTICE_VERSION in
// src/services/breakRules.js, so earlier agreement lapses.
export const BREAK_NOTICE = [
  'Choose whether an ad may sometimes appear after a puzzle. The game and your rewards are the same either way.',
  'If you allow ads, Playgama and its partners receive your IP address and device details, and may store or read data on this device to deliver, limit and measure the ads and detect fraud. Some of this data goes outside the EU, to the United Arab Emirates and the United States.',
  'Your choice stays on this device. Permission lasts 6 months, and a refusal lasts until you change it. You can do that at any time in Settings.',
];
// No partner list exists yet, so no real ad can be allowed: only the preprod preview
// shows this text (docs/ad-breaks.md, before turning real ads on).
export const PREVIEW_NOTICE =
  'Preview for testers: the ads are pretend. Nothing is loaded and nobody is contacted. The list of partners will appear here before any real ad.';
// The pretend consent window and the pretend ad.
export const PREVIEW_WORDS = {
  consent:
    'Test consent window, in place of the one a certified consent platform would show. Let the pretend ads store data on this device, be chosen and be measured?',
  refuse: 'Refuse',
  accept: 'Accept',
  break: 'Test ad. Nothing was loaded and nobody was contacted.',
  close: 'Close',
};
export const breakMessages = () => [
  ...BREAK_NOTICE,
  PREVIEW_NOTICE,
  ...Object.values(PREVIEW_WORDS),
];
