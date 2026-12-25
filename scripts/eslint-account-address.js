// Players stream, so no screen of the game shows an account's email or IP address, whole or
// masked. A component that reads one from the account or the data summary is about to show it.
const ADDRESS = /^(email|pendingEmail|lastIp)$/;

export default {
  meta: {
    type: 'problem',
    messages: {
      shown:
        'Never show an account’s email or IP address, not even masked: players stream. Say that it is hidden; the data download has it.',
    },
  },
  create(context) {
    const report = (node) => context.report({ node, messageId: 'shown' });
    const read = {
      MemberExpression(node) {
        if (ADDRESS.test(node.computed ? node.property.value : node.property.name)) report(node);
      },
      'ObjectPattern > Property'(node) {
        if (ADDRESS.test(node.key.name)) report(node);
      },
    };
    const template = context.sourceCode.parserServices.defineTemplateBodyVisitor;
    return template ? template(read, read) : read;
  },
};
