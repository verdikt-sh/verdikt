import { suite } from "../../kit/cases.js";
import { inHost } from "./host-sandbox.js";
import { srcHoldsOnlyKnownFiles as rule } from "./src-holds-only-known-files.js";

const source = "export const hostLabel = 1;";
const says = {
  root: /is not a file the root of `packages\/host\/src` accepts/,
  folder: /a folder `packages\/host\/src` does not have/,
  command: /has no slot in `command\/`/,
  subfolder: /sits in a subfolder of `rpc\/`/,
  suffix: /does not end in/,
};

suite(rule, {
  accepts: [
    ...[
      "entry.ts",
      "compile-cache.ts",
      "main.ts",
      "host.module.ts",
      "host-protocol.ts",
      "watchdog.ts",
      "pty-process.ts",
      "pty-process-protocol.ts",
      "test-agents.ts",
      "main.spec.ts",
      "lifecycle.spec.ts",
      "rpc/host.router.ts",
      "rpc/rpc.server.ts",
      "rpc/host.router.spec.ts",
      "rpc/mappers/system.mapper.ts",
      "rpc/mappers/system.mapper.spec.ts",
      "transport/parent-channel.ts",
      "transport/node-ipc-channel.ts",
      "transport/parent-channel.spec.ts",
      "transport/command-socket.ts",
      "command/command-server.ts",
      "command/runners.spec.ts",
      "command/runners/index.ts",
      "command/runners/task/task.runners.ts",
      "command/runners/task/task-list.runner.ts",
      "support/booted-host.spec.ts",
    ].map((path) => ({
      title: `the host file ${path}`,
      file: inHost(path),
      source,
    })),
    {
      title: "a file of another package",
      file: "/work/verdikt/packages/sdk/src/helpers.ts",
      source,
    },
    {
      title: "a file of the host outside src",
      file: "/work/verdikt/packages/host/scripts/measure-boot.ts",
      source,
    },
  ],
  rejects: [
    ...["helpers.ts", "host.service.ts", "main.tsx", "entry.test.ts"].map(
      (path) => ({
        title: `the unknown root file ${path}`,
        file: inHost(path),
        source,
        problems: [{ says: says.root, line: 1, column: 1 }],
      }),
    ),
    {
      title: "a file in an unknown folder",
      file: inHost("adapters/sqlite.adapter.ts"),
      source,
      problems: [{ says: says.folder }],
    },
    {
      title: "a file in a subfolder of rpc",
      file: inHost("rpc/system/system.router.ts"),
      source,
      problems: [{ says: says.subfolder }],
    },
    {
      title: "a file in a subfolder of rpc/mappers",
      file: inHost("rpc/mappers/system/system.mapper.ts"),
      source,
      problems: [{ says: says.subfolder }],
    },
    ...[
      "command/Server.ts",
      "command/helpers/text.ts",
      "command/runners/task.runners.ts",
      "command/runners/task/helpers.ts",
      "command/runners/task/list/task-list.runner.ts",
    ].map((path) => ({
      title: `the command file ${path} with no slot`,
      file: inHost(path),
      source,
      problems: [{ says: says.command }],
    })),
    ...[
      "rpc/helpers.ts",
      "rpc/.router.ts",
      "rpc/host.handler.ts",
      "rpc/mappers/system.router.ts",
      "rpc/mappers/.mapper.ts",
      "transport/parent-port.ts",
      "transport/-channel.ts",
    ].map((path) => ({
      title: `the misnamed folder file ${path}`,
      file: inHost(path),
      source,
      problems: [{ says: says.suffix }],
    })),
  ],
});
