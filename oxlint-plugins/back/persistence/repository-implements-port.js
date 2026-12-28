import { segments } from "../../kit/paths.js";
import { labelClass } from "./class-label.js";
import {
  collectImportBindings,
  resolveImportedName,
} from "./import-bindings.js";
import { joinAsPascal } from "./pascal-case.js";

export const repositoryImplementsPort = {
  id: "repository-implements-port",
  meta: {
    type: "problem",
    docs: {
      description:
        "Require each repository class to implement the port declared in its own repository folder.",
    },
    schema: [],
  },
  create(context) {
    const fileName = segments(context.filename).at(-1) ?? "";
    if (!fileName.endsWith(".repository.ts")) return {};
    const slug = fileName.split(".")[0];
    const port = `${joinAsPascal(slug, "-")}RepositoryPort`;
    const inDatabaseFolder = segments(context.filename).at(-2) === "database";
    let bindings = new Map();
    let exported = new Set();
    return {
      Program(program) {
        bindings = collectImportBindings(program);
        exported = exportedLater(program);
      },
      ClassDeclaration(node) {
        if (node.abstract) return;
        if (isHelperOfItsFile(node, exported)) return;
        const implementsPort = (node.implements ?? []).some((clause) =>
          isOwnPort(resolveImportedName(clause.expression, bindings), {
            slug,
            port,
            inDatabaseFolder,
          }),
        );
        if (implementsPort) return;
        context.report({
          node: node.id ?? node,
          message: `${labelClass(node)} is a repository but does not implement ${port}. Import it from './${slug}.repository.port' (an alias path finishing in '${inDatabaseFolder ? "database" : slug}/${slug}.repository.port' works too) and add \`implements ${port}\`, so each adapter can replace another behind that contract. No port yet? Create ${slug}.repository.port.ts in this folder.`,
        });
      },
    };
  },
};

function exportedLater(program) {
  const names = new Set();
  for (const statement of program.body) {
    if (statement.type === "ExportNamedDeclaration") {
      for (const { local } of statement.specifiers) names.add(local.name);
    } else if (
      statement.type === "ExportDefaultDeclaration" &&
      statement.declaration.type === "Identifier"
    ) {
      names.add(statement.declaration.name);
    }
  }
  return names;
}

function isHelperOfItsFile(node, exported) {
  return !node.parent.type.startsWith("Export") && !exported.has(node.id?.name);
}

function isOwnPort(target, { slug, port, inDatabaseFolder }) {
  if (!target || target.name !== port) return false;
  const portModule = `${slug}.repository.port`;
  return (
    target.source === `./${portModule}` ||
    target.source.endsWith(`/${slug}/${portModule}`) ||
    (inDatabaseFolder && target.source.endsWith(`/database/${portModule}`))
  );
}
