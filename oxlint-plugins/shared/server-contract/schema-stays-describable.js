import { locateInServerContractSource } from "./server-contract-file.js";

const zodFactories = new Map([
  ["strictObject", "strictObject"],
  ["any", "any"],
  ["custom", "custom"],
]);

const schemaMethods = new Map([
  ["strict", "strict"],
  ["transform", "transform"],
  ["refine", "refine"],
  ["superRefine", "refine"],
]);

export const schemaStaysDescribable = {
  id: "schema-stays-describable",
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep every schema of the server contract to what its OpenAPI document can describe and what an older or newer peer can still read.",
    },
    schema: [],
    messages: {
      strictObject:
        "`z.strictObject()` makes a server of this release refuse a field a newer app adds, and an app refuse a field a newer server adds, so the contract could never grow (ADR-0007). Use `z.object()`.",
      strict:
        "`.strict()` makes a server of this release refuse a field a newer app adds, and an app refuse a field a newer server adds, so the contract could never grow (ADR-0007). Drop it.",
      any: "`z.any()` describes nothing in the OpenAPI document, so oasdiff cannot see a change behind it. Declare the shape.",
      custom:
        "`z.custom()` runs code the OpenAPI document cannot show, so oasdiff cannot see what it accepts. Declare the shape with zod's built-in schemas.",
      transform:
        "`.{{method}}()` changes the value after it is read, which the OpenAPI document cannot show, so an app and a server could read the same field differently. Keep the contract to plain shapes and convert in the mapper.",
      refine:
        "`.{{method}}()` adds a rule the OpenAPI document cannot show, so oasdiff cannot see it narrow what is accepted. Use a constraint zod describes (`.min()`, `.max()`, `.regex()`, or an enum with a `.catch()` fallback, `enum-tolerates-new-values`) or check it in the server.",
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
          callee.property.type !== "Identifier"
        )
          return;
        const method = callee.property.name;
        const isZod =
          callee.object.type === "Identifier" && callee.object.name === "z";
        if (isZod && zodFactories.has(method)) {
          context.report({ node, messageId: zodFactories.get(method) });
          return;
        }
        if (schemaMethods.has(method)) {
          context.report({
            node,
            messageId: schemaMethods.get(method),
            data: { method },
          });
        }
      },
    };
  },
};
