const browserGlobals = new Set(['window', 'self', 'navigator', 'localStorage', 'sessionStorage']);
const restrictedProperties = new Set([
  'localStorage',
  'sessionStorage',
  'navigator',
  'google',
  'download',
]);
function propertyName(node) {
  if (!node.computed && node.property.type === 'Identifier') return node.property.name;
  if (node.computed && node.property.type === 'Literal') return node.property.value;
  if (
    node.computed &&
    node.property.type === 'TemplateLiteral' &&
    node.property.expressions.length === 0
  )
    return node.property.quasis[0].value.cooked;
  return undefined;
}
function isReference(node) {
  const parent = node.parent;
  if (
    (parent.type === 'MemberExpression' || parent.type === 'Property') &&
    parent.property === node &&
    !parent.computed
  )
    return false;
  if (parent.type === 'Property' && parent.key === node && !parent.computed && !parent.shorthand)
    return false;
  return parent.type !== 'ImportSpecifier' && parent.type !== 'ImportDefaultSpecifier';
}
export const platformBoundaryRule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { boundary: 'Browser/native APIs must be accessed through src/platform/.' },
  },
  create(context) {
    const report = (node) => context.report({ node, messageId: 'boundary' });
    return {
      Identifier(node) {
        if (browserGlobals.has(node.name) && isReference(node)) report(node);
      },
      MemberExpression(node) {
        if (restrictedProperties.has(propertyName(node))) report(node);
        if (
          node.object.type === 'Identifier' &&
          node.object.name === 'globalThis' &&
          node.computed &&
          propertyName(node) === undefined
        )
          report(node);
      },
      CallExpression(node) {
        if (
          node.callee.type === 'MemberExpression' &&
          propertyName(node.callee) === 'setAttribute' &&
          node.arguments[0]?.type === 'Literal' &&
          node.arguments[0].value === 'download'
        )
          report(node);
      },
      JSXAttribute(node) {
        if (node.name.type === 'JSXIdentifier' && node.name.name === 'download') report(node);
      },
      Property(node) {
        if (node.parent.type !== 'ObjectPattern') return;
        const name = node.key.type === 'Identifier' ? node.key.name : node.key.value;
        if (restrictedProperties.has(name)) report(node);
      },
    };
  },
};
