import { expect, it } from 'vitest';
import { CHAPTERS } from '../src/data/campaign';
import { LEVELS_PER_CHAPTER } from '../src/data/chapters';
import { levelConfig } from '../src/game/engine/LevelGenerator';
import { simulateCampaignLevel } from './helpers/campaignSimulation';

// Star and chest targets come from simulated play, but CI skips those simulations
// (testing/levels). This plays each chapter's finale once and compares its score and moves with
// the play the targets were last checked against, so a change to the hints, the engine or the
// scoring cannot leave them stale unseen.
const RECORD = './fixtures/level-play.json';
const STALE =
  'These finales play differently than when the star and chest targets were last checked. ' +
  'Run `npm run record:level-play` in Docker: it runs every level simulation, then renews this ' +
  'record. Recalibrate the targets it rejects (docs/star-ratings.md)';

it('plays each chapter as it did when its targets were last checked', async () => {
  const lines = CHAPTERS.map((_, chapter) => {
    const id = (chapter + 1) * LEVELS_PER_CHAPTER;
    const { score, turns } = simulateCampaignLevel(levelConfig(id), 1);
    return `  "${id}": { "score": ${score}, "moves": ${turns} }`;
  });
  await expect(`{\n${lines.join(',\n')}\n}\n`, STALE).toMatchFileSnapshot(RECORD);
}, 120000);
