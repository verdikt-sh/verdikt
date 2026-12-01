import { suite } from "../../kit/cases.js";
import { readsThePlatformOnlyInConfig as rule } from "./reads-the-platform-only-in-config.js";

const adapter =
  "/repo/packages/core/src/modules/git/adapters/git/cli-git.adapter.ts";
const says = (what) =>
  new RegExp(`^\`${what}\` reads the platform outside config`);

suite(rule, {
  accepts: [
    {
      title: "the config service, the one reader",
      file: "/repo/packages/core/src/modules/config/config.service.ts",
      source: "hostPlatformOf(process.platform);",
    },
    {
      title: "a spec",
      file: "/repo/packages/core/src/modules/process/adapters/process/procfs-process-table.client.spec.ts",
      source: 'describe.runIf(process.platform === "linux");',
    },
    {
      title: "the platform passed in",
      file: adapter,
      source: "NEEDS_DEVELOPER_TOOLS[this.options.platform];",
    },
    {
      title: "another member of process",
      file: adapter,
      source: "process.arch;",
    },
    {
      title: "another member of os",
      file: adapter,
      source:
        'import { homedir } from "node:os";\nimport os from "node:os";\nos.homedir();',
    },
  ],
  rejects: [
    {
      title: "process.platform",
      file: adapter,
      source: 'process.platform === "darwin";',
      problems: [{ says: says("process.platform"), line: 1 }],
    },
    {
      title: "process.platform through globalThis",
      file: adapter,
      source: 'globalThis.process.platform === "darwin";',
      problems: [{ says: says("process.platform"), line: 1 }],
    },
    {
      title: "a destructured platform",
      file: adapter,
      source: "const { platform } = process;",
      problems: [{ says: says("const { platform } = process"), line: 1 }],
    },
    {
      title: "the platform function of os",
      file: adapter,
      source: 'import { platform } from "node:os";',
      problems: [{ says: says('import { platform } from "node:os"'), line: 1 }],
    },
    {
      title: "the platform function through a namespace import",
      file: adapter,
      source: 'import * as os from "os";\nos.platform();',
      problems: [{ says: says("os.platform"), line: 2 }],
    },
  ],
});
