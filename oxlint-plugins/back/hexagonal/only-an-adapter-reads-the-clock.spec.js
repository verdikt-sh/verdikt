import { suite } from "../../kit/cases.js";
import { onlyAnAdapterReadsTheClock as rule } from "./only-an-adapter-reads-the-clock.js";

const service = "/repo/packages/core/src/modules/task/task.service.ts";

suite(rule, {
  accepts: [
    {
      title: "the adapter of the clock",
      file: "/repo/packages/core/src/modules/clock/adapters/clock/system-clock.adapter.ts",
      source: "export const now = () => new Date();",
    },
    {
      title: "a service that builds a date from a value",
      file: service,
      source: "export const copy = (at) => new Date(at.getTime());",
    },
    {
      title: "a service that measures how long something takes",
      file: service,
      source: "export const until = performance.now() + 100;",
    },
    {
      title: "a spec",
      file: "/repo/packages/core/src/modules/task/task.service.spec.ts",
      source: "export const now = Date.now();",
    },
    {
      title: "a program of the server, which hands the clock out",
      file: "/repo/apps/server/src/updater.ts",
      source: "export const now = () => new Date();",
    },
    {
      title: "a command of the host, which stores no instant",
      file: "/repo/packages/host/src/command/command-text.ts",
      source: "export const now = new Date();",
    },
  ],
  rejects: [
    {
      title: "a service, each way",
      file: service,
      source:
        "export const a = new Date();\nexport const b = Date.now();\nexport const c = Date();",
      problems: [
        { says: /^new Date\(\) reads/, line: 1 },
        { says: /^Date\.now\(\) reads/, line: 2 },
        { says: /^Date\(\) reads/, line: 3 },
      ],
    },
    {
      title: "a repository of the server",
      file: "/repo/apps/server/src/sync/database/sync.repository.ts",
      source: "export const at = new Date();",
      problems: 1,
    },
    {
      title: "a class of the server's updater",
      file: "/repo/apps/server/src/updater/server-updater.ts",
      source: "export const at = new Date().toISOString();",
      problems: 1,
    },
  ],
});
