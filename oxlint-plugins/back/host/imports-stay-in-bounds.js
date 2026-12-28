import { readName } from "../../kit/ast.js";
import { moduleSourceVisitors } from "../../kit/module-sources.js";
import { isCoreMessage, isCoreMessageInSlot } from "../core/core-surface.js";
import { isSpecFile, locateInHostSource } from "./host-file.js";

const nestEnhancers = new Set([
  "UseFilters",
  "UseGuards",
  "UseInterceptors",
  "UsePipes",
]);

const coreLibrary = /^@repo\/core\/libs\//;
const coreExceptions =
  /^@repo\/core\/libs\/exceptions\/exception(\.base|\.codes)?$/;
const databaseService = "@repo/core/modules/database/database.service";
const electron = /^electron(\/|$)/;
const rpcForbidden =
  /^(@repo\/db|kysely|better-sqlite3|(node:)?fs|(node:)?child_process)(\/|$)/;

export const importsStayInBounds = {
  id: "imports-stay-in-bounds",
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep packages/host/src imports inside the host's boundaries: no Electron, no Nest enhancers, never DatabaseService, core messages only in the rpc layer, core exceptions only there and in command/, and no I/O in the rpc layer. Which files of a core module the host may import is verdikt-core/imports-only-public-api's job.",
    },
    schema: [],
    messages: {
      electron:
        "The host never imports Electron: it runs as a utilityProcess that only receives a MessagePort, and Electron APIs belong in apps/desktop.",
      nestEnhancer:
        "`{{name}}` never runs in a Nest standalone application context, which serves no HTTP route; put cross-cutting logic in oRPC middleware instead.",
      databaseService:
        "`DatabaseService` holds the whole database and stays in core's `database` module (ADR-0017). The host asks for a connection through a token: declare it in `src/host.module.ts`, provide it with `CoreDatabaseModule.provideTables(<TOKEN>)`, and get it with `app.get(<TOKEN>)`.",
      coreLibrary:
        "The host takes nothing from `@repo/core/libs/` but the exceptions, and only in `rpc/` and `command/`, which tell their code to whoever called. `{{source}}` is core internals: reach what it does through a core module's service.",
      messageOutsideRpc:
        "Only `rpc/` sends messages on the bus and maps their results, so a core `*.query`, `*.command` or `*.response.dto` such as `{{source}}` is imported there and nowhere else in the host.",
      messageOutOfSlot:
        "`{{source}}` is not in its slot: the host imports a message from `<module>/commands/<name>/<name>.command`, `<module>/queries/<name>/<name>.query` or the `<name>.response.dto` beside it, where its handler is mounted.",
      rpcIo:
        "The rpc layer only sends messages on the bus and maps their results, so it never touches `{{source}}`; that work belongs in a core module behind its handler.",
    },
  },
  create(context) {
    const place = locateInHostSource(context.filename);
    if (place === null) return {};
    const spec = isSpecFile(place.fileName);
    const inRpcFolder = place.folders[0] === "rpc";
    const inRpc = inRpcFolder && !spec;
    const tellsExceptions = inRpcFolder || place.folders[0] === "command";

    const check = (node, source, specifiers) => {
      if (electron.test(source)) {
        context.report({ node, messageId: "electron" });
        return;
      }
      if (source === "@nestjs/common") {
        for (const name of specifiers)
          if (nestEnhancers.has(name))
            context.report({ node, messageId: "nestEnhancer", data: { name } });
        return;
      }
      if (source === databaseService) {
        context.report({ node, messageId: "databaseService" });
        return;
      }
      if (coreLibrary.test(source)) {
        if (!(tellsExceptions && coreExceptions.test(source)))
          context.report({ node, messageId: "coreLibrary", data: { source } });
        return;
      }
      if (isCoreMessage(source)) {
        if (!inRpcFolder)
          context.report({
            node,
            messageId: "messageOutsideRpc",
            data: { source },
          });
        else if (!isCoreMessageInSlot(source))
          context.report({
            node,
            messageId: "messageOutOfSlot",
            data: { source },
          });
        return;
      }
      if (inRpc && rpcForbidden.test(source))
        context.report({ node, messageId: "rpcIo", data: { source } });
    };

    return moduleSourceVisitors((node, source) =>
      check(node, source, readImportedNames(node)),
    );
  },
};

function readImportedNames(node) {
  if (node.type === "ImportDeclaration")
    return node.specifiers
      .filter((specifier) => specifier.type === "ImportSpecifier")
      .map((specifier) => readName(specifier.imported));
  if (node.type === "ExportNamedDeclaration")
    return node.specifiers.map((specifier) => readName(specifier.local));
  return [];
}
