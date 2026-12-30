export function clockReadVisitors(onRead) {
  return {
    NewExpression(node) {
      if (isGlobal(node.callee, "Date") && node.arguments.length === 0)
        onRead(node, "new Date()");
    },
    CallExpression(node) {
      if (isGlobal(node.callee, "Date")) onRead(node, "Date()");
    },
    MemberExpression(node) {
      const name = propertyOf(node);
      if (name === "now" && isGlobal(node.object, "Date"))
        onRead(node, "Date.now()");
      if (name === "timeOrigin" && isGlobal(node.object, "performance"))
        onRead(node, "performance.timeOrigin");
    },
  };
}

function isGlobal(node, name) {
  if (node.type === "Identifier") return node.name === name;
  return (
    node.type === "MemberExpression" &&
    node.object.type === "Identifier" &&
    node.object.name === "globalThis" &&
    propertyOf(node) === name
  );
}

function propertyOf(node) {
  return !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
}
