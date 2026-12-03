import { isProcess, readName, readStaticKey } from "../../kit/ast.js";
import { toPosix } from "../../kit/paths.js";

const reader = "packages/core/src/modules/config/config.service.ts";
const osModule = /^(node:)?os$/;

function isPlatformKey(property) {
  return (
    property.type === "Property" &&
    !property.computed &&
    readName(property.key) === "platform"
  );
}

export const readsThePlatformOnlyInConfig = {
  id: "reads-the-platform-only-in-config",
  meta: {
    type: "problem",
    docs: {
      description:
        "Let only `CoreConfigService.getHostPlatform()` read the platform the core runs on, so every module answers for the same platforms, an unsupported one fails at boot, and a new one cannot compile until each per-platform table has its entry (ADR-0152).",
    },
    schema: [],
    messages: {
      reading:
        "`{{what}}` reads the platform outside config, and a platform the core does not support would fall through to whichever branch this check ends on. Take it from `CoreConfigService.getHostPlatform()`, a `HostPlatform`, pass it to what needs it, and pick what differs from a `Record<HostPlatform, …>`, so a new platform fails to compile until every table has its entry (ADR-0152). Specs may read it.",
    },
  },
  create(context) {
    const { filename } = context;
    if (filename.endsWith(".spec.ts") || toPosix(filename).endsWith(reader))
      return {};
    const osNames = new Set();
    const report = (node, what) =>
      context.report({ node, messageId: "reading", data: { what } });
    return {
      ImportDeclaration(node) {
        if (!osModule.test(node.source.value)) return;
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier") {
            if (readName(specifier.imported) === "platform")
              report(
                specifier,
                `import { platform } from "${node.source.value}"`,
              );
          } else {
            osNames.add(specifier.local.name);
          }
        }
      },
      MemberExpression(node) {
        if (readStaticKey(node) !== "platform") return;
        if (isProcess(node.object)) report(node, "process.platform");
        else if (
          node.object.type === "Identifier" &&
          osNames.has(node.object.name)
        )
          report(node, `${node.object.name}.platform`);
      },
      VariableDeclarator(node) {
        if (
          isProcess(node.init) &&
          node.id.type === "ObjectPattern" &&
          node.id.properties.some(isPlatformKey)
        )
          report(node, "const { platform } = process");
      },
    };
  },
};
