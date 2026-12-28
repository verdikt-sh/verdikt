import { calledName, locateInCoreOrServer, memberName } from "./core-source.js";

const READ_METHOD =
  /^(get|find|list|count|exists|has|search|read|load|watch)(?![a-z])/;
const REPOSITORY_TYPE = /Repository(Port)?$/;

export const handlerWritesOneRepository = {
  id: "handler-writes-one-repository",
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Warn when a command handler writes through two repositories, since a command writes one aggregate and two writes that must land together belong in one repository method.",
    },
    schema: [],
  },
  create(context) {
    const place = locateInCoreOrServer(context.filename);
    if (!place?.fileName.endsWith(".command-handler.ts")) return {};
    return {
      ClassDeclaration(node) {
        const repositories = injectedRepositories(node);
        if (repositories.size < 2) return;
        const written = new Map();
        visit(node.body, (call) => {
          const target = writtenRepository(call, repositories);
          const first = written.get(target);
          if (
            target !== null &&
            (first === undefined || call.start < first.start)
          )
            written.set(target, call);
        });
        if (written.size < 2) return;
        const names = [...written.entries()]
          .toSorted(([, left], [, right]) => left.start - right.start)
          .map(([name]) => `\`${name}\``);
        context.report({
          node: node.id ?? node,
          message: `${node.id?.name ?? "This handler"} writes through ${names.join(" and ")}. A command changes one aggregate, and each repository save opens its own transaction, so a failure between the two leaves the first write without the second (ADR-0018). Keep one write here and let the other aggregate react to an event, or, when both must land together, give one repository a method named after the operation that writes both in one transaction.`,
        });
      },
    };
  },
};

function injectedRepositories(classNode) {
  const constructor = classNode.body.body.find(
    (member) =>
      member.type === "MethodDefinition" && member.kind === "constructor",
  );
  const names = new Set();
  for (const parameter of constructor?.value.params ?? []) {
    if (parameter.type !== "TSParameterProperty") continue;
    const { parameter: binding } = parameter;
    const typeName =
      binding.typeAnnotation?.typeAnnotation?.typeName?.name ?? "";
    if (binding.type === "Identifier" && REPOSITORY_TYPE.test(typeName))
      names.add(binding.name);
  }
  return names;
}

function writtenRepository(call, repositories) {
  const method = calledName(call);
  if (method === null || READ_METHOD.test(method)) return null;
  const receiver = call.callee.object;
  if (receiver?.type !== "MemberExpression") return null;
  if (receiver.object.type !== "ThisExpression") return null;
  const field = memberName(receiver);
  return repositories.has(field) ? field : null;
}

function visit(node, onCall) {
  const stack = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current.type === "CallExpression") onCall(current);
    for (const [key, value] of Object.entries(current)) {
      if (key === "parent") continue;
      for (const child of Array.isArray(value) ? value : [value]) {
        if (typeof child?.type === "string") stack.push(child);
      }
    }
  }
}
