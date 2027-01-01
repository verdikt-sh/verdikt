import { suite } from "../../kit/cases.js";
import { placesDataOnlyInConfig as rule } from "./places-data-only-in-config.js";

const module = "/repo/packages/core/src/modules/team/team.module.ts";
const says = (method) =>
  new RegExp(`^\`${method}\\(\\)\` gives this file the data folder`);

suite(rule, {
  accepts: [
    {
      title: "a path the config places",
      file: module,
      source: 'config.dataPath("shared-documents");',
    },
    {
      title: "the config service",
      file: "/repo/packages/core/src/modules/config/config.service.ts",
      source: "dirname(this.getSqlitePath());",
    },
    {
      title: "the database, which opens the file",
      file: "/repo/packages/core/src/modules/database/database.module.ts",
      source: "config.getSqlitePath();",
    },
    {
      title: "the command launcher, which is told the folder",
      file: "/repo/packages/core/src/modules/command-install/services/command-launcher-place/command-launcher-place.service.ts",
      source: "this.config.findDataFolder();",
    },
    {
      title: "a spec",
      file: "/repo/packages/core/src/modules/config/config.service.spec.ts",
      source: "config.getSqlitePath();",
    },
  ],
  rejects: [
    {
      title: "a folder placed beside the database",
      file: module,
      source: 'join(dirname(config.getSqlitePath()), "shared-documents");',
      problems: [{ says: says("getSqlitePath"), line: 1 }],
    },
    {
      title: "the database path that may be absent",
      file: module,
      source: "this.config.findSqlitePath();",
      problems: [{ says: says("findSqlitePath"), line: 1 }],
    },
    {
      title: "the data folder read elsewhere",
      file: "/repo/packages/host/src/main.ts",
      source: 'app.get(CoreConfigService)["findDataFolder"]();',
      problems: [{ says: says("findDataFolder"), line: 1 }],
    },
    {
      title: "the database module asking for the folder",
      file: "/repo/packages/core/src/modules/database/database.module.ts",
      source: "config.findDataFolder();",
      problems: [{ says: says("findDataFolder"), line: 1 }],
    },
  ],
});
