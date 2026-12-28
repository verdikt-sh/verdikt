import { isInDatabaseModule, locateInCoreOrServer } from "./core-source.js";

const DATABASE_TYPES = new Set([
  "Kysely",
  "Transaction",
  "ControlledTransaction",
]);

const TABLES_FILE = /\/database\/[a-z0-9-]+\.tables$/;

export const portHidesTheDatabase = {
  id: "port-hides-the-database",
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep Kysely, Transaction and ControlledTransaction out of every port, so a caller can never hand a transaction across a port and the repository alone decides what one transaction holds.",
    },
    schema: [],
  },
  create(context) {
    const place = locateInCoreOrServer(context.filename);
    if (!place?.fileName.endsWith(".port.ts") || isInDatabaseModule(place))
      return {};
    const namespaces = new Set();
    return {
      ImportDeclaration(node) {
        if (TABLES_FILE.test(node.source.value)) {
          context.report({
            node,
            message: `A port imports \`${node.source.value}\`, the tables file that holds a module's database handle. A port is the contract a handler or another module sees, and a handle in it, even under an alias, lets a caller open or pass a transaction (ADR-0018). Take and return aggregates and plain values.`,
          });
          return;
        }
        if (node.source.value !== "kysely") return;
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") {
            namespaces.add(specifier.local.name);
            continue;
          }
          const imported =
            specifier.type === "ImportSpecifier"
              ? (specifier.imported.name ?? specifier.imported.value)
              : null;
          if (DATABASE_TYPES.has(imported))
            report(context, specifier, imported);
        }
      },
      TSQualifiedName(node) {
        if (
          node.left.type === "Identifier" &&
          namespaces.has(node.left.name) &&
          DATABASE_TYPES.has(node.right.name)
        )
          report(context, node, node.right.name);
      },
    };
  },
};

function report(context, node, name) {
  context.report({
    node,
    message: `A port names \`${name}\` from kysely. A port is the contract a handler or another module sees, and a database handle in it lets a caller open or pass a transaction and spread one atomic write over several calls (ADR-0018). Take and return aggregates and plain values; when two writes must land together, add one repository method named after the operation and let the repository open the transaction.`,
  });
}
