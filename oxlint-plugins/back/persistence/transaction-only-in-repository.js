import { calledName, locateInCoreOrServer } from "./core-source.js";

const TRANSACTION_METHODS = new Set(["transaction", "startTransaction"]);

const SERVICE_ON_ITS_TABLE =
  " A module table that is no aggregate has no repository and no transaction: a service that injects `<MODULE>_DB` runs one query per call on it.";

export const transactionOnlyInRepository = {
  id: "transaction-only-in-repository",
  meta: {
    type: "problem",
    docs: {
      description:
        "Open a database transaction only inside a *.repository.ts file, so atomic writes live behind a repository method named after the operation.",
    },
    schema: [],
  },
  create(context) {
    const place = locateInCoreOrServer(context.filename);
    if (
      place === null ||
      place.isSpec ||
      place.fileName.endsWith(".repository.ts")
    )
      return {};
    return {
      CallExpression(node) {
        const method = calledName(node);
        if (!TRANSACTION_METHODS.has(method)) return;
        context.report({
          node,
          message: `\`.${method}()\` opens a database transaction outside a repository. A transaction belongs to the repository that writes the aggregate (ADR-0018): a handler calls one repository method, and two writes that must land together become one repository method named after the operation, such as \`supersede(previous, next)\`, which opens the transaction itself. Move this code into a *.repository.ts file.${place.isServer ? "" : SERVICE_ON_ITS_TABLE}`,
        });
      },
    };
  },
};
