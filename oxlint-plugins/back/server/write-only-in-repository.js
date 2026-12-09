import { isSpecFile, locateInServerSource } from "./server-file.js";

const WRITE_METHODS = new Set([
  "insertInto",
  "updateTable",
  "deleteFrom",
  "replaceInto",
  "mergeInto",
]);

export const writeOnlyInRepository = {
  id: "write-only-in-repository",
  meta: {
    type: "problem",
    docs: {
      description:
        "Write a table of the server only inside a *.repository.ts file, so every write goes through the repository that owns the table; reads stay open to query handlers.",
    },
    schema: [],
  },
  create(context) {
    const place = locateInServerSource(context.filename);
    if (
      place === null ||
      isSpecFile(place.fileName) ||
      place.fileName.endsWith(".repository.ts")
    )
      return {};
    return {
      CallExpression(node) {
        const { callee } = node;
        if (
          callee.type !== "MemberExpression" ||
          callee.computed ||
          callee.property.type !== "Identifier" ||
          !WRITE_METHODS.has(callee.property.name)
        )
          return;
        context.report({
          node,
          message: `\`.${callee.property.name}()\` writes a table outside a repository. On the server, a table is written only by the repository that owns it, so its invariants, its transaction and its rows' shape stay in one place. Add a method named after the operation to that \`*.repository.ts\` file and call it from the command handler or service; a query handler may keep reading the table with \`selectFrom\`.`,
        });
      },
    };
  },
};
