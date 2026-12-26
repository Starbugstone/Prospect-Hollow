import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// Every rejected line below once stood in the suite and broke with the next release's levels,
// eras, ranks or save format, or left a browser check waiting for a page that had thrown.
const eslint = new ESLint();
async function complaints(code, filePath) {
  const [{ messages }] = await eslint.lintText(code, { filePath });
  return messages.filter(({ ruleId, fatal }) => fatal || ruleId === 'no-restricted-syntax');
}

describe('Tests that outlive the next content release', () => {
  const check = (code) => complaints(`${code};`, 'testing/example.test.js');
  it.each([
    'expect(parseSaveFile(campaign.exportSave()).schemaVersion).toBe(4)',
    'expect(JSON.parse(saved.get(SAVE_KEY)).schemaVersion).toBe(3)',
    "expect(ERAS.at(-1).id).toBe('twin-hollows')",
    'expect(ERAS.findLast((era) => era.enabled).id).toBe(ERA)',
    "expect(ERAS.map((era) => era.id)).toEqual(['frontier', 'river-rail'])",
    "expect(ERAS.filter((e) => e.enabled).map((e) => e.id)).toEqual(['frontier', 'river-rail'])",
    "expect(elementLevels('lanterns')).toMatchObject({ pieces: 244, chapters: [42, 115] })",
    "expect(ages).toContain('Silver · 2 of 3')",
    "expect(html).toContain('Aucun rang · 0 sur 4')",
    'expect(LEVEL_COUNT).toBe(606)',
    'expect(ERAS.length).toBe(17)',
  ])('rejects %s', async (code) => {
    expect(await check(code)).toHaveLength(1);
  });
  it.each([
    'expect(parseSaveFile(text).schemaVersion).toBe(SAVE_SCHEMA_VERSION)',
    'expect(LEVEL_COUNT).toBeGreaterThanOrEqual(606)',
    'expect(LEVEL_COUNT).toBe(LEVEL_NAMES.length)',
    'expect(ERAS.map((era) => era.id)).toEqual(SHIPPED_ERAS)',
    "expect(eraCast(ERAS.at(-1).id).has('duck')).toBe(false)",
    'expect(new Set(designs).size).toBe(ERAS.length)',
    "expect(ages).toContain(`Silver · ${rankCount('ages', 2)}`)",
    "expect(html).toContain('Stage 5 of 5')",
    // The one deliberate reminder to raise the save format (testing/shared-game-rules.test.js).
    'expect({ schema: SAVE_SCHEMA_VERSION, levels: LEVEL_COUNT }).toEqual({ schema: 6, levels: 690 })',
  ])('accepts %s', async (code) => {
    expect(await check(code)).toEqual([]);
  });
});

describe('Towns in browser page scripts', () => {
  const check = (script) =>
    complaints(`fixturePage({ script: \`${script}\` });`, 'testing/browser/example.cjs');
  it.each([
    "window.town={era:'twin-hollows',buildings:{airport:3},buildingEras:{airport:'moonward'}};",
    "const town = { era: 'hollow-rising', projects: {}, coins: 0 };",
  ])('rejects %s', async (script) => {
    expect(await check(script)).toHaveLength(1);
  });
  it.each([
    "window.town=createTown();town.era='twin-hollows';",
    'town = { ...opening, coins: 5 };',
    'town.value={...town.value,projects:{}};',
  ])('accepts %s', async (script) => {
    expect(await check(script)).toEqual([]);
  });
});
