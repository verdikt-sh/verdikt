export function clockReadVisitors(onRead) {
  return {
    NewExpression(node) {
      if (isDate(node.callee) && node.arguments.length === 0)
        onRead(node, "new Date()");
    },
    CallExpression(node) {
      if (isDate(node.callee)) onRead(node, "Date()");
      else if (isDateNow(node.callee)) onRead(node, "Date.now()");
    },
  };
}

function isDate(node) {
  return node.type === "Identifier" && node.name === "Date";
}

function isDateNow(node) {
  return (
    node.type === "MemberExpression" &&
    !node.computed &&
    isDate(node.object) &&
    node.property.type === "Identifier" &&
    node.property.name === "now"
  );
}
