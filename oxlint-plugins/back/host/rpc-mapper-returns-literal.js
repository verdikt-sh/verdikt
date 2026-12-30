import { isMapperFile } from "./host-file.js";

const functionTypes = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
  "FunctionDeclaration",
]);
const coreMessage =
  /^@repo\/core\/modules\/[^/]+\/(queries|commands)\/([^/]+)\/\2\.(query|command)$/;
const sdkContract = /^@repo\/sdk(\/[a-z-]+)?$/;
const sdkHelpers = new Set([
  "@repo/sdk/automation-title",
  "@repo/sdk/electron-bridge",
  "@repo/sdk/electron-client",
  "@repo/sdk/exception-code-list",
  "@repo/sdk/exception-codes",
  "@repo/sdk/start-choice",
  "@repo/sdk/task-title",
  "@repo/sdk/terminal-channel",
  "@repo/sdk/uuid-v7",
  "@repo/sdk/variant-path",
]);
const casts = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
  "TSNonNullExpression",
]);

export const rpcMapperReturnsLiteral = {
  id: "rpc-mapper-returns-literal",
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every function of an rpc/mappers/*.mapper.ts to be either an input mapper that returns one new core message built from an object literal, or a response mapper that returns the output type of @repo/sdk, or of one of its contract entries such as @repo/sdk/notification, as one object literal, or null, built field by field.",
    },
    schema: [],
    messages: {
      notTyped:
        "Annotate `{{name}}` with the type `@repo/sdk` (or its contract entry, such as `@repo/sdk/notification`) infers from the procedure's output schema, as in `(info: GetHostInfoResponseDto): HostInfo`, so the compiler checks every field against the contract.",
      notALiteral:
        "`{{name}}` returns one object literal, or `null`, written in a single `return`, after at most an `if (param === null) return null;` for a nullable output: a literal built field by field is the only shape where the compiler rejects a field the contract does not have. For a union output, write one mapper per member and pick the member in the literal of the mapper that calls them; to reuse the projection of another module, re-export its mapper from this file under an alias, as in `export { toFileRead as toTeamDocument } from ...`.",
      spread:
        "Name each field instead of spreading: `...` copies whatever the other side adds into this one, and the mapper stops choosing what crosses the boundary.",
      messageNotTyped:
        "Annotate `{{name}}` with the message it builds, as in `(input: OpenTerminalInput): OpenTerminalCommand`, so the router's bus call reads its result type from it.",
      messageNotLiteral:
        "`{{name}}` returns `new {{message}}({ ... })` with each field named from the input, in a single `return`: passing the input whole lets a field the contract adds reach core unchecked, because TypeScript does not reject extra fields of a variable.",
      notACoreMessage:
        "`{{message}}` is not imported from a core `*.query` or `*.command` file. An input mapper builds the core message the router sends on the bus.",
      wholeInput:
        "Do not pass `{{input}}` whole: name each field core takes, so a field the contract adds never reaches core unchecked.",
      cast: "Do not cast inside a mapper: a cast tells the compiler to stop checking the very fields the mapper exists to check.",
      anyType:
        "No `any` in a mapper: it switches off the checks between the contract and core that the mapper is for.",
    },
  },
  create(context) {
    if (!isMapperFile(context.filename)) return {};
    let imports = new Map();
    const inspect = (node, name) => {
      const returned = readReturned(node);
      if (returned?.type === "NewExpression") {
        inspectInputMapper(context, node, name, returned, imports);
        return;
      }
      inspectResponseMapper(context, node, name, returned, imports);
    };
    return {
      Program(program) {
        imports = collectImports(program);
        for (const statement of program.body) {
          const declaration =
            statement.type === "ExportNamedDeclaration" ||
            statement.type === "ExportDefaultDeclaration"
              ? statement.declaration
              : statement;
          if (declaration?.type === "FunctionDeclaration") {
            inspect(declaration, declaration.id?.name ?? "default");
          } else if (declaration?.type === "VariableDeclaration") {
            for (const declarator of declaration.declarations) {
              if (functionTypes.has(declarator.init?.type))
                inspect(declarator.init, declarator.id.name);
            }
          }
        }
      },
      TSAnyKeyword(node) {
        context.report({ node, messageId: "anyType" });
      },
      ...Object.fromEntries(
        [...casts].map((type) => [
          type,
          (node) => context.report({ node, messageId: "cast" }),
        ]),
      ),
    };
  },
};

function inspectResponseMapper(context, node, name, returned, imports) {
  if (!returnsSdkType(node.returnType, imports)) {
    context.report({
      node: node.id ?? node,
      messageId: "notTyped",
      data: { name },
    });
    return;
  }
  if (
    returned === null ||
    !(
      returned.type === "ObjectExpression" ||
      (returned.type === "Literal" && returned.value === null)
    )
  ) {
    context.report({
      node: returned ?? node.body,
      messageId: "notALiteral",
      data: { name },
    });
    return;
  }
  if (returned.type === "ObjectExpression") reportSpreads(context, returned);
}

function inspectInputMapper(context, node, name, created, imports) {
  const message =
    created.callee.type === "Identifier" ? created.callee.name : "?";
  if (!coreMessage.test(imports.get(message)?.source ?? "")) {
    context.report({
      node: created.callee,
      messageId: "notACoreMessage",
      data: { message },
    });
    return;
  }
  const annotated = node.returnType?.typeAnnotation;
  if (
    annotated?.type !== "TSTypeReference" ||
    annotated.typeName.type !== "Identifier" ||
    annotated.typeName.name !== message
  ) {
    context.report({
      node: node.id ?? node,
      messageId: "messageNotTyped",
      data: { name },
    });
    return;
  }
  const [props, ...rest] = created.arguments;
  if (
    rest.length > 0 ||
    (props !== undefined && props.type !== "ObjectExpression")
  ) {
    context.report({
      node: props ?? created,
      messageId: "messageNotLiteral",
      data: { name, message },
    });
    return;
  }
  if (props === undefined) return;
  reportSpreads(context, props);
  reportWholeInput(context, node, props);
}

function reportWholeInput(context, node, props) {
  const input =
    node.params[0]?.type === "Identifier" ? node.params[0].name : null;
  for (const property of props.properties) {
    if (
      property.type === "Property" &&
      property.value.type === "Identifier" &&
      property.value.name === input
    )
      context.report({
        node: property.value,
        messageId: "wholeInput",
        data: { input },
      });
  }
}

function reportSpreads(context, object) {
  for (const property of object.properties) {
    if (property.type === "SpreadElement")
      context.report({ node: property, messageId: "spread" });
  }
}

function collectImports(program) {
  const imports = new Map();
  for (const statement of program.body) {
    if (statement.type !== "ImportDeclaration") continue;
    for (const specifier of statement.specifiers) {
      imports.set(specifier.local.name, {
        source: statement.source.value,
        named: specifier.type === "ImportSpecifier",
      });
    }
  }
  return imports;
}

function returnsSdkType(returnType, imports) {
  const type = returnType?.typeAnnotation;
  if (type?.type !== "TSTypeReference" || type.typeName.type !== "Identifier")
    return false;
  const binding = imports.get(type.typeName.name);
  return (
    sdkContract.test(binding?.source ?? "") &&
    !sdkHelpers.has(binding.source) &&
    binding.named &&
    (type.typeArguments ?? type.typeParameters) === undefined
  );
}

function readReturned(node) {
  const { body } = node;
  if (body.type !== "BlockStatement") return body;
  const statements =
    body.body.length === 2 && isNullGuard(body.body[0], node.params[0])
      ? body.body.slice(1)
      : body.body;
  if (statements.length !== 1) return null;
  const [statement] = statements;
  return statement.type === "ReturnStatement" ? statement.argument : null;
}

function isNullGuard(statement, param) {
  if (statement.type !== "IfStatement" || statement.alternate !== null)
    return false;
  const { test } = statement;
  const checksParam =
    test.type === "BinaryExpression" &&
    test.operator === "===" &&
    test.left.type === "Identifier" &&
    param?.type === "Identifier" &&
    test.left.name === param.name &&
    isNullLiteral(test.right);
  if (!checksParam) return false;
  const consequent =
    statement.consequent.type === "BlockStatement" &&
    statement.consequent.body.length === 1
      ? statement.consequent.body[0]
      : statement.consequent;
  return (
    consequent.type === "ReturnStatement" && isNullLiteral(consequent.argument)
  );
}

function isNullLiteral(node) {
  return node?.type === "Literal" && node.value === null;
}
