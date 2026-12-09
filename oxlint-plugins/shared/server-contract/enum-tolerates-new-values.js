import { locateInServerContractSource } from "./server-contract-file.js";

const enumFactories = new Set(["enum", "nativeEnum"]);

export const enumToleratesNewValues = {
  id: "enum-tolerates-new-values",
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep every enum of the server contract readable by a peer that does not know a value a newer release adds, with a `.catch()` fallback or a bounded string.",
    },
    schema: [],
    messages: {
      strictEnum:
        '`z.{{factory}}()` refuses any value it does not list, so the day a release adds one, an older app or server fails to read the whole answer or request that carries it (ADR-0007). Chain `.catch(<the safest value>)` right after it, such as `.catch("private")` or `.catch("member")`, so an older peer reads an unknown value as that one; or use a bounded string (`z.string().min(1).max(n)`) and let the reader skip what it does not know. Keep it strict only where a fallback would write a wrong value, with an `oxlint-disable-next-line` that says why.',
    },
  },
  create(context) {
    if (locateInServerContractSource(context.filename) === null) return {};
    return {
      CallExpression(node) {
        const { callee } = node;
        if (
          callee.type !== "MemberExpression" ||
          callee.computed ||
          callee.property.type !== "Identifier" ||
          callee.object.type !== "Identifier" ||
          callee.object.name !== "z" ||
          !enumFactories.has(callee.property.name) ||
          isCaught(node)
        )
          return;
        context.report({
          node,
          messageId: "strictEnum",
          data: { factory: callee.property.name },
        });
      },
    };
  },
};

function isCaught(node) {
  const member = node.parent;
  return (
    member?.type === "MemberExpression" &&
    member.object === node &&
    !member.computed &&
    member.property.type === "Identifier" &&
    member.property.name === "catch" &&
    member.parent?.type === "CallExpression" &&
    member.parent.callee === member
  );
}
