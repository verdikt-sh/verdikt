import { readStaticKey } from "../../kit/ast.js";
import { toPosix } from "../../kit/paths.js";

const core = "packages/core/src/modules/";

const readers = {
  getSqlitePath: [
    `${core}config/config.service.ts`,
    `${core}database/database.module.ts`,
  ],
  findSqlitePath: [`${core}config/config.service.ts`],
  findDataFolder: [
    `${core}command-install/services/command-launcher-place/command-launcher-place.service.ts`,
    `${core}app-storage/app-storage.service.ts`,
  ],
};

export const placesDataOnlyInConfig = {
  id: "places-data-only-in-config",
  meta: {
    type: "problem",
    docs: {
      description:
        "Let only `CoreConfigService.dataPath(name)` place a file in the data folder, so everything Verdikt writes there is in one typed list, and the storage screen can say what each takes (ADR-0351).",
    },
    schema: [],
    messages: {
      placing:
        "`{{method}}()` gives this file the data folder, and what it writes there would be in no list: nobody would see its size nor clean it. Add its name to `DATA_PATHS` in `libs/paths/data-path.ts`, say in `DATA_PATH_USES` of the app storage which kind it counts in, and place it with `config.dataPath(name)` (ADR-0351). Specs may read it.",
    },
  },
  create(context) {
    const filename = toPosix(context.filename);
    if (filename.endsWith(".spec.ts")) return {};
    return {
      MemberExpression(node) {
        const method = readStaticKey(node);
        if (!Object.hasOwn(readers, method ?? "")) return;
        if (readers[method].some((reader) => filename.endsWith(reader))) return;
        context.report({ node, messageId: "placing", data: { method } });
      },
    };
  },
};
