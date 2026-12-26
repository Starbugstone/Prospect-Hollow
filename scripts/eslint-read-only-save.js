// save() returns false when storage failed, but also for a town this build may only read
// (saved by a newer version, or unreadable). Nothing went wrong there and no retry helps, so
// code that asks whether the save worked has to settle the read-only town first.
const isSave = (node) =>
  node?.type === 'CallExpression' &&
  node.callee.property?.name === 'save' &&
  (node.callee.object.name === 'campaign' ||
    node.callee.object.callee?.name === 'useCampaignStore');
// The answer decides something: a condition, or one side of && and ||.
function decides(node) {
  const { parent } = node;
  if (parent.type === 'UnaryExpression') return true;
  if (parent.type === 'LogicalExpression') return true;
  return ['IfStatement', 'ConditionalExpression'].includes(parent.type) && parent.test === node;
}

export default {
  meta: {
    type: 'problem',
    messages: {
      readOnly:
        'save() is also false for a town this build may only read, where nothing failed. Check campaign.readOnly in this function first.',
    },
    schema: [],
  },
  create(context) {
    const functions = [];
    return {
      ':function'() {
        functions.push({ saves: [], readOnly: false });
      },
      'MemberExpression[property.name="readOnly"]'() {
        for (const current of functions) current.readOnly = true;
      },
      CallExpression(node) {
        if (isSave(node) && decides(node)) functions.at(-1)?.saves.push(node);
      },
      ':function:exit'() {
        const { saves, readOnly } = functions.pop();
        if (readOnly) return;
        for (const node of saves) context.report({ node, messageId: 'readOnly' });
      },
    };
  },
};
