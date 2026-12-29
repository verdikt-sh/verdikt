import { ok } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { suite } from "../../kit/cases.js";
import { outsideLibrariesStayInAdapters as rule } from "./outside-libraries-stay-in-adapters.js";
import { libraryExceptions } from "./outside-library-exceptions.js";
import { locateShippedFile, outsidePackage } from "./ports-and-libraries.js";

const core = (path) => `/repo/packages/core/src/${path}`;
const host = (path) => `/repo/packages/host/src/${path}`;
const server = (path) => `/repo/apps/server/src/${path}`;

const refused = (library) => ({
  says: new RegExp(`^\`${library}\` is an outside library`),
});

suite(rule, {
  accepts: [
    {
      title: "an adapter of the core, statically and dynamically",
      file: core("modules/export/adapters/archive-writer/yazl.client.ts"),
      source:
        'import type { ZipFile } from "yazl";\nexport const load = () => import("yazl");',
    },
    {
      title: "a repository of the server",
      file: server("load/database/load-figures.repository.ts"),
      source: 'import { sql } from "kysely";',
    },
    {
      title: "the libraries the code is written with, in a domain",
      file: core("modules/load/domain/load.catalog.ts"),
      source:
        'import { Injectable } from "@nestjs/common";\nimport { z } from "zod";',
    },
    {
      title: "node, with and without its prefix, and the repo's own code",
      file: core("modules/task/task.service.ts"),
      source:
        'import { join } from "node:path";\nimport { rm } from "fs/promises";\nimport { a } from "@repo/sdk/label";\nimport { b } from "./b";',
    },
    {
      title: "the server's own alias",
      file: server("sync/sync.service.ts"),
      source: 'import { a } from "~/accounts/accounts.service";',
    },
    {
      title: "a service of the core that queries its module's tables",
      file: core("modules/task/services/task-outbox/task-outbox.service.ts"),
      source: 'import { sql } from "kysely";',
    },
    {
      title: "a spec",
      file: core("modules/task/task.service.spec.ts"),
      source: 'import * as fc from "fast-check";',
    },
    {
      title: "a helper under test-utils",
      file: server("updater/test-utils/fake-docker.ts"),
      source: 'import { WebSocket } from "ws";',
    },
    {
      title: "a package the rule does not hold",
      file: "/repo/packages/db/src/index.ts",
      source: 'import { sql } from "kysely";',
    },
    {
      title: "an import() of a path only known when it runs",
      file: core("modules/task/task.service.ts"),
      source: "export const load = (path) => import(path);",
    },
  ],
  rejects: [
    {
      title: "a service",
      file: core("modules/task/task.service.ts"),
      source: 'import { Cron } from "croner";',
      problems: [refused("croner")],
    },
    {
      title: "a mapper that parses YAML",
      file: core("modules/mcp-server/mappers/mcp-declaration.mapper.ts"),
      source: 'import { parseDocument } from "yaml";',
      problems: [refused("yaml")],
    },
    {
      title: "a domain that queries the database",
      file: core("modules/task/domain/task/task.aggregate.ts"),
      source: 'import type { Selectable } from "kysely";',
      problems: [refused("kysely")],
    },
    {
      title: "a type, a re-export, an import() and a type import()",
      file: server("auth/auth.service.ts"),
      source:
        'import type { Auth } from "better-auth";\nexport { admin } from "better-auth/plugins";\nexport const load = () => import("better-auth/node");\nexport type Load = typeof import("better-auth");',
      problems: [
        refused("better-auth"),
        refused("better-auth"),
        refused("better-auth"),
        refused("better-auth"),
      ],
    },
    {
      title: "a port, even inside adapters/",
      file: core("modules/clock/adapters/clock/clock.port.ts"),
      source: 'import type { Cron } from "croner";',
      problems: [refused("croner")],
    },
    {
      title: "a port beside the services that query",
      file: core("modules/team/services/board/board.port.ts"),
      source: 'import type { Selectable } from "kysely";',
      problems: [refused("kysely")],
    },
    {
      title: "a lib",
      file: core("libs/async/wake.ts"),
      source: 'import { Subject } from "rxjs";',
      problems: [refused("rxjs")],
    },
    {
      title: "a scoped library, in the host",
      file: host("host.module.ts"),
      source: 'import { RPCHandler } from "@orpc/server/message-port";',
      problems: [refused("@orpc/server")],
    },
    {
      title: "a folder that only shares the name of an adapter folder",
      file: server("libs/database/pool.ts"),
      source: 'import { Pool } from "pg";',
      problems: [refused("pg")],
    },
  ],
});

void describe("the exceptions", () => {
  const root = join(import.meta.dirname, "../../..");
  const tracked = execFileSync("git", ["ls-files"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }).split("\n");
  const imported = /(?:from|import)\s*\(?\s*"([^"]+)"/gu;
  const librariesOf = (file) =>
    [...readFileSync(join(root, file), "utf8").matchAll(imported)].flatMap(
      ([, source = ""]) => outsidePackage(source) ?? [],
    );
  for (const { library, files, adr } of libraryExceptions) {
    void it(`${library} in ${files} is still needed`, () => {
      ok(
        tracked.some(
          (file) =>
            files.test(file) &&
            locateShippedFile(join(root, file)) !== null &&
            librariesOf(file).some((name) => library.test(name)),
        ),
      );
    });
    void it(`${library} in ${files} is allowed by an accepted ADR`, () => {
      const file = tracked.find((path) => path.startsWith(`docs/adr/${adr}-`));
      ok(file !== undefined, `no ADR-${adr}`);
      ok(readFileSync(join(root, file), "utf8").includes("status: accepted"));
    });
  }
});
