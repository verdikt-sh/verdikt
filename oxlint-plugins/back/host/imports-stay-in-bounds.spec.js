import { suite } from "../../kit/cases.js";
import { inHost } from "./host-sandbox.js";
import { importsStayInBounds as rule } from "./imports-stay-in-bounds.js";

const electron = /^The host never imports Electron/;
const enhancer = (name) => new RegExp(`^\`${name}\` never runs`);
const library =
  /^The host takes nothing from `@repo\/core\/libs\/` but the exceptions/;
const outsideRpc = /^Only `rpc\/` sends messages on the bus/;
const outOfSlot = /is not in its slot/;
const databaseService = /^`DatabaseService` holds the whole database/;
const rpcIo = (source) =>
  new RegExp(
    `^The rpc layer only sends messages on the bus and maps their results, so it never touches \`${source}\``,
  );

suite(rule, {
  accepts: [
    {
      title: "the composition root wiring core modules",
      file: inHost("host.module.ts"),
      source:
        'import { Module } from "@nestjs/common";\nimport { CoreDatabaseModule } from "@repo/core/modules/database/database.module";\n',
    },
    {
      title: "the watchdog program starting the runner of its module",
      file: inHost("watchdog.ts"),
      source:
        'import { runWatchdog } from "@repo/core/modules/process/watchdog/watchdog.runner";',
    },
    {
      title: "the router calling a core service",
      file: inHost("rpc/host.router.ts"),
      source:
        'import { implement } from "@orpc/server";\nimport { SystemService } from "@repo/core/modules/system/system.service";\nimport { hostContract } from "@repo/sdk";\n',
    },
    {
      title: "the router sending a core query and a core command",
      file: inHost("rpc/host.router.ts"),
      source:
        'import { GetHostInfoQuery } from "@repo/core/modules/system/queries/get-host-info/get-host-info.query";\nimport { OpenTerminalCommand } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";\n',
    },
    {
      title: "a mapper reading the response dto of a query",
      file: inHost("rpc/mappers/system.mapper.ts"),
      source:
        'import type { GetHostInfoResponseDto } from "@repo/core/modules/system/queries/get-host-info/get-host-info.response.dto";\n',
    },
    {
      title: "a spec reading a core test utility",
      file: inHost("host.module.spec.ts"),
      source:
        'import { reportMessageHandlers } from "@repo/core/test-utils/message-handlers";\n',
    },
    {
      title: "the protocol reading the typed config contract",
      file: inHost("host-protocol.ts"),
      source:
        'import type { CoreEnvironmentKey } from "@repo/core/modules/config/config.config";',
    },
    {
      title: "the entry using node:module",
      file: inHost("entry.ts"),
      source: 'import { enableCompileCache } from "node:module";',
    },
    {
      title: "a spec next to the router touching the file system",
      file: inHost("rpc/host.router.spec.ts"),
      source: 'import { mkdtempSync } from "node:fs";',
    },
    {
      title: "the transport reading the file system",
      file: inHost("transport/parent-channel.ts"),
      source: 'import { readFileSync } from "node:fs";',
    },
    {
      title: "the rpc server reading the exception base",
      file: inHost("rpc/rpc.server.ts"),
      source:
        'import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";',
    },
    {
      title: "a command telling the code of a core exception",
      file: inHost("command/command-failure.ts"),
      source:
        'import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";',
    },
    {
      title: "an rpc spec comparing the exception codes",
      file: inHost("rpc/host.router.spec.ts"),
      source:
        'import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";\nimport { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";',
    },
    {
      title: "the pty process taking the runner core builds for it",
      file: inHost("pty-process.ts"),
      source:
        'import { createPtyRunner } from "@repo/core/modules/pty/pty.runner";',
    },
    {
      title: "a file outside the host",
      file: "/work/verdikt/apps/desktop/src/main/main.ts",
      source: 'import { app } from "electron";',
    },
  ],
  rejects: [
    {
      title: "the host entry point reaching DatabaseService",
      file: inHost("main.ts"),
      source:
        'import { DatabaseService } from "@repo/core/modules/database/database.service";',
      problems: [{ says: databaseService, line: 1 }],
    },
    {
      title: "a spec of the host reaching DatabaseService",
      file: inHost("main.spec.ts"),
      source:
        'import type { DatabaseService } from "@repo/core/modules/database/database.service";',
      problems: [{ says: databaseService }],
    },
    {
      title: "Electron in the host, specs included",
      file: inHost("main.spec.ts"),
      source:
        'import { app } from "electron";\nexport { net } from "electron/main";\nawait import("electron");',
      problems: [
        { says: electron, line: 1 },
        { says: electron, line: 2 },
        { says: electron, line: 3 },
      ],
    },
    {
      title: "a Nest guard and an interceptor",
      file: inHost("rpc/rpc.server.ts"),
      source:
        'import { Injectable, UseGuards, UseInterceptors } from "@nestjs/common";',
      problems: [
        { says: enhancer("UseGuards") },
        { says: enhancer("UseInterceptors") },
      ],
    },
    {
      title: "the exception base outside the rpc folder",
      file: inHost("main.ts"),
      source:
        'import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";',
      problems: [{ says: library }],
    },
    {
      title: "another core lib in the rpc folder",
      file: inHost("rpc/rpc.server.ts"),
      source: 'import { Entity } from "@repo/core/libs/ddd/entity.base";',
      problems: [{ says: library }],
    },
    {
      title: "a query outside the rpc folder",
      file: inHost("main.ts"),
      source:
        'import { GetHostInfoQuery } from "@repo/core/modules/system/queries/get-host-info/get-host-info.query";',
      problems: [{ says: outsideRpc }],
    },
    {
      title: "a message file named after another folder",
      file: inHost("rpc/host.router.ts"),
      source:
        'import { GetHostInfoQuery } from "@repo/core/modules/system/queries/get-host-info/other.query";',
      problems: [{ says: outOfSlot }],
    },
    {
      title: "a response dto outside the rpc folder",
      file: inHost("main.ts"),
      source:
        'import type { GetHostInfoResponseDto } from "@repo/core/modules/system/queries/get-host-info/get-host-info.response.dto";',
      problems: [{ says: outsideRpc }],
    },
    {
      title: "the rpc layer doing I/O",
      file: inHost("rpc/host.router.ts"),
      source:
        'import { Kysely } from "kysely";\nimport Database from "better-sqlite3";\nimport { readFileSync } from "node:fs";\nimport { spawn } from "child_process";\nimport type { SqliteDatabase } from "@repo/db/sqlite/sqlite.database";',
      problems: [
        { says: rpcIo("kysely") },
        { says: rpcIo("better-sqlite3") },
        { says: rpcIo("node:fs") },
        { says: rpcIo("child_process") },
        { says: rpcIo("@repo/db/sqlite/sqlite.database") },
      ],
    },
  ],
});
