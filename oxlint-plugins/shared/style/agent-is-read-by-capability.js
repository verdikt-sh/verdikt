import { readName, readStringLiteral } from "../../kit/ast.js";
import { hasFolder } from "../../kit/paths.js";

const COMPARES = new Set(["===", "!==", "==", "!="]);
const AGENT_NAMES = new Set(["agent", "agentId"]);
const CONSTANT = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
const NAMES_AN_AGENT =
  /\/packages\/core\/src\/modules\/[^/]+\/domain\/[^/]+\/(?:[\w-]+-)?agent\.catalog\.ts$/;
const SPEC = /\.spec\.[cm]?[jt]sx?$/;

export const agentIsReadByCapability = {
  id: "agent-is-read-by-capability",
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to compare the agent of a session with a name written in the code or held by a constant, so what an agent can do is read from the capabilities it declares and a new agent needs no edit elsewhere (ADR-0313).",
    },
    schema: [],
    messages: {
      constant:
        "`{{name}}` holds the name of one coding agent, so the next agent would fall on the wrong side of this test. Read what it can do instead. When nothing says it, add a capability to `AgentProviderPort` (ADR-0313).",
      named:
        '`"{{name}}"` names one coding agent, so the next agent would fall on the wrong side of this test. Read what it can do instead: `capabilities` on the agents the host lists, or the capability itself on an `Agent` of the core. When none says it, add one to `AgentProviderPort` (ADR-0313).',
    },
  },
  create(context) {
    const { filename } = context;
    if (SPEC.test(filename) || hasFolder(filename, "e2e")) return {};
    const isCatalogue = NAMES_AN_AGENT.test(filename);
    const report = (node) => {
      const name = readStringLiteral(node);
      if (name === "") return;
      if (name !== null) {
        context.report({ node, messageId: "named", data: { name } });
      } else if (
        !isCatalogue &&
        node.type === "Identifier" &&
        CONSTANT.test(node.name)
      ) {
        context.report({
          node,
          messageId: "constant",
          data: { name: node.name },
        });
      }
    };
    return {
      BinaryExpression(node) {
        if (!COMPARES.has(node.operator)) return;
        if (isAgent(node.left)) report(node.right);
        else if (isAgent(node.right)) report(node.left);
      },
      SwitchStatement(node) {
        if (!isAgent(node.discriminant)) return;
        for (const { test } of node.cases) {
          if (test !== null) report(test);
        }
      },
    };
  },
};

function isAgent(node) {
  if (node.type === "ChainExpression") return isAgent(node.expression);
  if (node.type === "Identifier") return AGENT_NAMES.has(node.name);
  if (node.type !== "MemberExpression" || node.computed) return false;
  const name = readName(node.property);
  return (
    AGENT_NAMES.has(name) ||
    (name === "id" && lastNameOf(node.object) === "agent")
  );
}

function lastNameOf(node) {
  if (node.type === "Identifier") return node.name;
  return node.type === "MemberExpression" && !node.computed
    ? readName(node.property)
    : null;
}
