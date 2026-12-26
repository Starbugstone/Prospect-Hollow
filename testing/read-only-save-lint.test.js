import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const eslint = new ESLint();
const complaints = async (body) => {
  const code = `export function act(campaign) { ${body} }`;
  const [{ messages }] = await eslint.lintText(code, { filePath: 'src/services/example.js' });
  return messages.map(({ ruleId }) => ruleId);
};

// The first is how the handoff to another window refused a town that a newer version had saved.
it.each([
  'if (!campaign.save()) throw new Error(campaign.saveWarning);',
  "return !campaign.saveWarning || campaign.save() ? '' : 'Free some storage space';",
  "return campaign.save() ? '' : 'Free some storage space';",
])('rejects taking a read-only town for a failed save: %s', async (body) => {
  expect(await complaints(body)).toEqual(['save/read-only-first']);
});
it.each([
  'if (campaign.readOnly) return; if (!campaign.save()) throw new Error(campaign.saveWarning);',
  "if (!campaign.readOnly) { if (!campaign.save()) return 'Free some storage space'; }",
  'campaign.save();',
])('accepts %s', async (body) => {
  expect(await complaints(body)).toEqual([]);
});
