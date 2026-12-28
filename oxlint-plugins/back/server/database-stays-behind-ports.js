import { moduleSourceVisitors } from "../../kit/module-sources.js";
import { segments } from "../../kit/paths.js";
import { isSpecFile, locateInServerSource } from "./server-file.js";

const databaseLibrary = /^(kysely|pg|@repo\/db)(\/|$)/;

const migrations = /^@repo\/db\/.+\.migrations$/;

const port = /\.port$/;

const adapterFolders = new Set(["database", "adapters"]);

export const databaseStaysBehindPorts = {
  id: "database-stays-behind-ports",
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep Kysely, pg, the table types and the tables themselves inside the server's adapters, so that services, handlers and other modules ask a port.",
    },
    schema: [],
    messages: {
      library:
        "`{{source}}` is how the server stores its data today, and only an adapter knows it: a file of a module's `database/` or `adapters/` folder, or of `src/libs/postgres/`. A port names plain types too, so that nothing of the database crosses it. Add the operation to the module's `*.repository.port.ts` and inject its token (ADR-0320).",
      implementation:
        "`{{source}}` is the inside of an adapter. From outside, a `database/` folder offers its `*.port` alone, and only the adapters and the `*.module.ts` of the same module see the rest: write `@Inject(<NAME>_REPOSITORY)` and type the parameter with the port's interface. For another module's data, ask that module's service (ADR-0320).",
      tables:
        "`.{{name}}()` hands over the tables themselves. A `*.module.ts` calls `provideTables(<MODULE>_DB)` for its own repositories, and an adapter that cannot do with that calls `forTables()`; everything else injects a port (ADR-0320).",
    },
  },
  create(context) {
    const place = locateInServerSource(context.filename);
    if (place === null || isSpecFile(place.fileName)) return {};
    const inAdapter = isAdapter(place);
    return {
      ...moduleSourceVisitors((node, source) => {
        const messageId = refusal(place, source, inAdapter);
        if (messageId !== null)
          context.report({ node, messageId, data: { source } });
      }),
      CallExpression({ callee }) {
        if (
          inAdapter ||
          callee.type !== "MemberExpression" ||
          callee.computed ||
          callee.property.type !== "Identifier"
        )
          return;
        const { name } = callee.property;
        if (
          name === "forTables" ||
          (name === "provideTables" && !isModuleFile(place))
        )
          context.report({
            node: callee.property,
            messageId: "tables",
            data: { name },
          });
      },
    };
  },
};

function isAdapter({ folders, fileName }) {
  if (fileName.endsWith(".port.ts")) return false;
  const [area, folder] = folders;
  return area === "libs" ? folder === "postgres" : adapterFolders.has(folder);
}

function isModuleFile({ fileName }) {
  return fileName.endsWith(".module.ts");
}

function refusal(place, source, inAdapter) {
  if (databaseLibrary.test(source)) {
    if (inAdapter) return null;
    const isAppModule = place.folders.length === 0 && isModuleFile(place);
    return isAppModule && migrations.test(source) ? null : "library";
  }
  const target = targetFolders(place, source);
  if (target === null) return null;
  const [area, folder] = target;
  const isInside =
    area === "libs" ? folder === "postgres" : folder === "database";
  if (!isInside || port.test(source)) return null;
  const isOwn = place.folders[0] === area;
  const mayReach = inAdapter
    ? isOwn || area === "libs"
    : isOwn && isModuleFile(place);
  return mayReach ? null : "implementation";
}

function targetFolders({ folders }, source) {
  if (source.startsWith("~/")) return segments(source.slice(2));
  if (!source.startsWith(".")) return null;
  const resolved = [...folders];
  for (const part of segments(source)) {
    if (part === "..") resolved.pop();
    else if (part !== ".") resolved.push(part);
  }
  return resolved;
}
