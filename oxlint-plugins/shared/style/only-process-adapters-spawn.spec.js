import { suite } from "../../kit/cases.js";
import { onlyProcessAdaptersSpawn as rule } from "./only-process-adapters-spawn.js";

const says = (source) =>
  new RegExp(`^\`${source}\` starts a process nobody will kill`);

suite(rule, {
  accepts: [
    {
      title: "the process adapter",
      file: "/repo/packages/core/src/modules/process/adapters/process/node-process.adapter.ts",
      source: 'import { spawn } from "node:child_process";',
    },
    {
      title: "the watchdog adapter",
      file: "/repo/packages/core/src/modules/process/adapters/watchdog/node-watchdog.adapter.ts",
      source: 'import { spawn } from "node:child_process";',
    },
    {
      title: "the shell environment adapter",
      file: "/repo/packages/core/src/modules/shell-environment/adapters/shell-environment/node-shell-environment.adapter.ts",
      source: 'import { spawn } from "node:child_process";',
    },
    {
      title: "the pty adapter",
      file: "/repo/packages/core/src/modules/pty/adapters/pty/node-pty.adapter.ts",
      source: 'import type { IPty } from "node-pty";',
    },
    {
      title: "a spec",
      file: "/repo/packages/host/src/main.spec.ts",
      source: 'import { fork } from "node:child_process";',
    },
    {
      title: "the desktop supervisor, which has its own rule",
      file: "/repo/apps/desktop/src/main/utility-child-supervisor.ts",
      source: 'import { spawn } from "node:child_process";',
    },
    {
      title: "the verdikt command, whose child ends with it",
      file: "/repo/packages/cli/src/main.ts",
      source: 'import { spawn } from "node:child_process";',
    },
    {
      title: "an unrelated import",
      file: "/repo/packages/host/src/main.ts",
      source: 'import { join } from "node:path";',
    },
  ],
  rejects: [
    {
      title: "the rest of the verdikt command",
      file: "/repo/packages/cli/src/terminal.ts",
      source: 'import { spawn } from "node:child_process";',
      problems: [{ says: says("node:child_process"), line: 1 }],
    },
    {
      title: "every import form, outside the adapters",
      file: "/repo/packages/core/src/modules/git/git.service.ts",
      source:
        'import { spawn } from "node:child_process";\nimport * as cp from "child_process";\nexport { exec } from "node:child_process";\nconst { fork } = await import("node:child_process");\nconst legacy = require("child_process");\nimport * as pty from "node-pty";',
      problems: [
        { says: says("node:child_process"), line: 1 },
        { says: says("child_process"), line: 2 },
        { says: says("node:child_process"), line: 3 },
        { says: says("node:child_process"), line: 4 },
        { says: says("child_process"), line: 5 },
        { says: says("node-pty"), line: 6 },
      ],
    },
    {
      title: "another module's adapters",
      file: "/repo/packages/core/src/modules/git/adapters/git/git.adapter.ts",
      source: 'import { execFile } from "node:child_process";',
      problems: [{ says: says("node:child_process"), line: 1 }],
    },
  ],
});
