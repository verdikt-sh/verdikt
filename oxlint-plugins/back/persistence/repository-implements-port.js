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
    let bindings = new Map();
    return {
      Program(program) {
        bindings = collectImportBindings(program);
      },
      ClassDeclaration(node) {
        if (node.abstract) return;
        if (isHelperOfItsFile(node)) return;
        const implementsPort = (node.implements ?? []).some((clause) =>
          isOwnPort(resolveImportedName(clause.expression, bindings), {
            slug,
            port,
          }),
        );
        if (implementsPort) return;
        context.report({
          node: node.id ?? node,
          message: `${labelClass(node)} is a repository but does not implement ${port}. Import it from './${slug}.repository.port' (an alias path finishing in '${slug}/${slug}.repository.port' works too) and add \`implements ${port}\`, so each adapter can replace another behind that contract. No port yet? Create ${slug}.repository.port.ts in this folder.`,
        });
      },
    };
  },
};

function isHelperOfItsFile(node) {
  return !node.parent.type.startsWith("Export");
}

function isOwnPort(target, { slug, port }) {
  if (!target || target.name !== port) return false;
  const portModule = `${slug}.repository.port`;
  return (
    target.source === `./${portModule}` ||
    target.source.endsWith(`/${slug}/${portModule}`) ||
    target.source.endsWith(`/database/${portModule}`)
  );
}
