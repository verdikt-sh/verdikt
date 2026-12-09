import { dirname, resolve } from "node:path";

import { moduleSourceVisitors } from "../../kit/module-sources.js";
import { segments, toPosix } from "../../kit/paths.js";
import {
  messageSuffixes,
  rootEntryRoles,
  runnerRole,
  sharedSuffixes,
} from "./core-surface.js";

const corePrefix = "@repo/core/";
const coreModulesPath = ["packages", "core", "src", "modules"];
const coreTestUtilsPath = ["packages", "core", "src", "test-utils"];
const appSourcePaths = [
  ["packages", "host", "src"],
  ["apps", "server", "src"],
];

const privateFolders = new Set(["database", "mappers"]);
const publishedDomainSuffixes = ["types", "catalog"];
const sourceExtension = /\.(?:[cm]?[jt]sx?)$/;

export const importsOnlyPublicApi = {
  id: "imports-only-public-api",
  meta: {
    type: "problem",
    docs: {
      description:
        "Let a core module, packages/host and apps/server import another core module only through its public files (its root module, service and config, events, exceptions, port types, and for an app its messages and runner), and keep the core test harness for specs.",
    },
    schema: [],
    messages: {
      privateFile:
        "`{{source}}` is private to core module `{{module}}`: its handlers, adapters, clients, domain, mappers, repositories and schemas can change without notice. From {{importer}}, a core module is reached only through {{surface}}. Ask the module's service for what you need, listen to its event, or read a type its service or port exports from your service or mapper. A file under your `domain/` may also read the `*.types.ts` and `*.catalog.ts` of another module's `domain/`, its published language; any other shape your domain needs, declare it in your domain and convert in the service or mapper, since a domain imports no port (`domain-imports-only-domain`).{{fromSpec}}",
      portValue:
        "`{{source}}` is a port: another core module may read its types, never its token or its values, since only the module that owns the port binds an adapter to it. Write `import type`, and reach the capability through the service `{{module}}` exports.{{fromSpec}}",
      messageBetweenModules:
        "Two core modules never exchange commands or queries: `{{source}}` belongs to the bus of `{{module}}`, which only `packages/host` and `apps/server` use. Call the service `{{module}}` exports, or react to one of its events.{{fromSpec}}",
      appOnly:
        "`{{source}}` is open to `packages/host` and `apps/server` only: a runner starts a module in a process of its own, so no other core module imports it. Call the service `{{module}}` exports instead.{{fromSpec}}",
      testHarness:
        "`@repo/core/test-utils/` is the test harness: it reaches inside modules to build fakes, so only specs import it. Production code takes the module's public files instead.",
    },
  },
  create(context) {
    const importer = locateImporter(context.filename);
    if (importer === null) return {};
    const spec = isSpec(context.filename);
    return moduleSourceVisitors((node, source) => {
      const target = locateTarget(context.filename, source);
      if (target === null) return;
      if (target.kind === "test-utils") {
        if (!spec && importer.kind !== "test-utils")
          context.report({ node, messageId: "testHarness" });
        return;
      }
      if (importer.kind === "test-utils") return;
      if (importer.kind === "module" && importer.module === target.module)
        return;
      const verdict = judge(importer, target.module, target.inner);
      if (verdict === "public") return;
      if (verdict === "port" && isTypeOnly(node)) return;
      context.report({
        node,
        messageId: verdict === "port" ? "portValue" : verdict,
        data: {
          source,
          module: target.module,
          importer: describeImporter(importer),
          surface: describeSurface(importer),
          fromSpec: spec
            ? " From a spec, build what the test needs with a helper of `@repo/core/test-utils/` instead, adding one there when none fits."
            : "",
        },
      });
    });
  },
};

function locateImporter(filename) {
  if (typeof filename !== "string") return null;
  const parts = segments(filename);
  const inModule = afterPath(parts, coreModulesPath);
  if (inModule !== null && inModule.length > 1)
    return {
      kind: "module",
      module: inModule[0],
      inDomain: inModule[1] === "domain",
    };
  if (afterPath(parts, coreTestUtilsPath) !== null)
    return { kind: "test-utils" };
  if (appSourcePaths.some((path) => afterPath(parts, path) !== null))
    return { kind: "app" };
  return null;
}

function locateTarget(filename, source) {
  if (source.startsWith(corePrefix)) {
    return readCoreParts(segments(source.slice(corePrefix.length)));
  }
  if (!source.startsWith("./") && !source.startsWith("../")) return null;
  const parts = segments(toPosix(resolve(dirname(filename), source)));
  const inModule = afterPath(parts, coreModulesPath);
  if (inModule !== null) return readCoreParts(["modules", ...inModule]);
  if (afterPath(parts, coreTestUtilsPath) !== null)
    return { kind: "test-utils" };
  return null;
}

function readCoreParts([area, ...rest]) {
  if (area === "test-utils") return { kind: "test-utils" };
  if (area !== "modules" || rest.length === 0) return null;
  const [module, ...inner] = rest;
  return { kind: "module", module, inner };
}

function judge(importer, module, inner) {
  const fileName = inner.at(-1);
  if (fileName === undefined) return "privateFile";
  const suffix = readSuffix(fileName);
  const folder = inner.length > 1 ? inner[0] : null;
  if (privateFolders.has(folder)) return "privateFile";
  if (
    importer.inDomain &&
    folder === "domain" &&
    publishedDomainSuffixes.includes(suffix)
  )
    return "public";
  if (suffix === "port") return "port";
  if (sharedSuffixes.includes(suffix))
    return folder === "adapters" ? "privateFile" : "public";
  if (rootEntryRoles.includes(suffix))
    return isRootFile(inner, module, suffix) ? "public" : "privateFile";
  if (suffix === runnerRole) {
    if (!isRunnerFile(inner, module)) return "privateFile";
    return importer.kind === "app" ? "public" : "appOnly";
  }
  if (!messageSuffixes.includes(suffix)) return "privateFile";
  return importer.kind === "app" ? "public" : "messageBetweenModules";
}

function isRootFile(inner, module, role) {
  return inner.length === 1 && stemOf(inner[0]) === `${module}.${role}`;
}

function isRunnerFile(inner, module) {
  if (inner.length === 1) return isRootFile(inner, module, runnerRole);
  return inner.length === 2 && stemOf(inner[1]) === `${inner[0]}.${runnerRole}`;
}

function stemOf(fileName) {
  return fileName.replace(sourceExtension, "");
}

function readSuffix(fileName) {
  const words = fileName.replace(sourceExtension, "").split(".");
  if (words.length < 2) return null;
  const last = words.at(-1);
  return last === "dto" && words.length > 2 ? `${words.at(-2)}.dto` : last;
}

function isTypeOnly(node) {
  switch (node.type) {
    case "TSImportType":
      return true;
    case "ImportDeclaration":
      return (
        node.importKind === "type" ||
        (node.specifiers.length > 0 &&
          node.specifiers.every(
            (specifier) =>
              specifier.type === "ImportSpecifier" &&
              specifier.importKind === "type",
          ))
      );
    case "ExportNamedDeclaration":
      return (
        node.exportKind === "type" ||
        (node.specifiers.length > 0 &&
          node.specifiers.every((specifier) => specifier.exportKind === "type"))
      );
    case "ExportAllDeclaration":
      return node.exportKind === "type";
    default:
      return false;
  }
}

function describeImporter(importer) {
  return importer.kind === "app"
    ? "`packages/host` or `apps/server`"
    : `core module \`${importer.module}\``;
}

function describeSurface(importer) {
  const shared =
    "its root `<module>.module.ts`, `<module>.service.ts` and `<module>.config.ts`, its `*.event.ts` and `*.exceptions.ts`, plus the types of its `*.port.ts`";
  if (importer.inDomain)
    return `${shared}, and, from a domain, the \`*.types.ts\` and \`*.catalog.ts\` of its \`domain/\``;
  return importer.kind === "app"
    ? `${shared}, its \`*.command.ts\`, \`*.query.ts\` and \`*.response.dto.ts\`, and its runner, \`<module>.runner.ts\` or \`<folder>/<folder>.runner.ts\``
    : shared;
}

function afterPath(parts, path) {
  for (let start = parts.length - path.length - 1; start >= 0; start -= 1) {
    if (path.every((word, offset) => parts[start + offset] === word))
      return parts.slice(start + path.length);
  }
  return null;
}

function isSpec(filename) {
  return /\.spec\.[cm]?[jt]sx?$/.test(filename);
}
