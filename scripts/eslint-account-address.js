// Players stream, so no screen of the game shows an account's email or IP address, whole or
// masked. Code that reads one from the account, the data overview or the data download is
// about to show it. The `email` a player types into a `form`, and its `errors`, are their own.
const ADDRESS = /^(email|pendingEmail|pendingEmailChange|lastIp|lastIpAddress)$/;
const OWN_TYPING = /^(form|errors)$/;

export default {
  meta: {
    type: 'problem',
    messages: {
      shown:
        'Never show an account’s email or IP address, not even masked: players stream. Say that it is hidden; the data download has it. Name what the player types `form.email`, or keep it in its own variable.',
    },
  },
  create(context) {
    const report = (node) => context.report({ node, messageId: 'shown' });
    const read = {
      MemberExpression(node) {
        const name = node.computed ? node.property.value : node.property.name;
        if (name === 'email' && OWN_TYPING.test(node.object.name)) return;
        if (ADDRESS.test(name)) report(node);
      },
      'ObjectPattern > Property'(node) {
        if (ADDRESS.test(node.computed ? node.key.value : (node.key.name ?? node.key.value)))
          report(node);
      },
    };
    const template = context.sourceCode.parserServices.defineTemplateBodyVisitor;
    return template ? template(read, read) : read;
  },
};
