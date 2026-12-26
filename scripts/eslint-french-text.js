import { readFileSync } from 'node:fs';

// Every catalog a French player can have loaded, by where its text belongs.
export const FRENCH_CATALOGS = [
  'src/i18n/fr.json',
  'src/i18n/town.fr.json',
  'src/i18n/problems.fr.json',
  'src/components/breaks/fr.json',
];
export const frenchText = Object.assign(
  {},
  ...FRENCH_CATALOGS.map((file) =>
    JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')),
  ),
);
// Errors the code itself handles or only the preprod debug tools raise; no player reads them.
const INTERNAL_ERRORS = new Set([
  'A protected mutation must finish synchronously.',
  'Journal reference expired.',
  'This puzzle was moved from another tab: it has no replayable start.',
]);
// runLog.js replays logs for the preprod debug tools, so its errors never reach a player.
const SHOWN_ERRORS = /\/src\/(services|stores|composables|components)\/(?!game\/runLog\.js$)/;

// The fixed strings an expression can produce: 'a', `a` and either side of a ? b : c or a ?? b.
function texts(node) {
  if (node?.type === 'Literal') return typeof node.value === 'string' ? [node.value] : [];
  if (node?.type === 'TemplateLiteral')
    return node.expressions.length ? [] : [node.quasis[0].value.cooked];
  if (node?.type === 'ConditionalExpression')
    return [...texts(node.consequent), ...texts(node.alternate)];
  if (node?.type === 'LogicalExpression') return [...texts(node.left), ...texts(node.right)];
  return [];
}

// Whether a value can end up inside the sentence: `${a}`, 'a' + b, also in one side of a ?:.
function composes(node) {
  if (node?.type === 'TemplateLiteral') return node.expressions.length > 0;
  if (node?.type === 'BinaryExpression')
    return node.operator === '+' && [node.left, node.right].some(isText);
  if (node?.type === 'ConditionalExpression')
    return composes(node.consequent) || composes(node.alternate);
  return node?.type === 'LogicalExpression' && (composes(node.left) || composes(node.right));
}
const isText = (node) => texts(node).length > 0 || composes(node);

export default {
  meta: {
    type: 'problem',
    messages: {
      missing:
        'French players would read this in English: {{ text }}. Add its French text to src/i18n/fr.json, to src/i18n/town.fr.json when only a settlement shows it, or to src/i18n/problems.fr.json when it only appears after a failure.',
      composed:
        't() cannot translate a sentence with a value already in it. Write the value as {name} and pass it: t(message, { name }).',
      composedError:
        'French cannot be found for an error with a value in it. Throw one fixed sentence and put the value on the error, as in error.status.',
    },
  },
  create(context) {
    const check = (node, value) => {
      for (const text of texts(value))
        if (/\p{L}/u.test(text) && !Object.hasOwn(frenchText, text))
          context.report({ node, messageId: 'missing', data: { text: JSON.stringify(text) } });
    };
    const script = {
      CallExpression(node) {
        // The titles of lazily loaded views and dialogs are translated when they show.
        if (/^asyncGame(View|Dialog)$/.test(node.callee.name) && node.arguments[1])
          check(node.arguments[1], node.arguments[1]);
        if (node.callee.type !== 'Identifier' || node.callee.name !== 't') return;
        const [message] = node.arguments;
        if (composes(message)) context.report({ node: message, messageId: 'composed' });
        check(message, message);
      },
      NewExpression(node) {
        const [message] = node.arguments;
        if (node.callee.name !== 'Error' || !SHOWN_ERRORS.test(context.filename)) return;
        if (composes(message)) context.report({ node: message, messageId: 'composedError' });
        if (!INTERNAL_ERRORS.has(message?.value)) check(message, message);
      },
    };
    const template = context.sourceCode.parserServices.defineTemplateBodyVisitor;
    return template ? template({ CallExpression: script.CallExpression }, script) : script;
  },
};
