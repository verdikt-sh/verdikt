import assert from "node:assert/strict";
import { join, relative } from "node:path";
import { describe, it } from "node:test";

import { AGENT_LOG_MESSAGES } from "../../packages/core/src/modules/problem-report/domain/diagnostics/agent-log-messages.catalog.ts";
import { COMMAND_LOG_MESSAGES } from "../../packages/core/src/modules/problem-report/domain/diagnostics/command-log-messages.catalog.ts";
import { FLOW_LOG_MESSAGES } from "../../packages/core/src/modules/problem-report/domain/diagnostics/flow-log-messages.catalog.ts";
import { GIT_LOG_MESSAGES } from "../../packages/core/src/modules/problem-report/domain/diagnostics/git-log-messages.catalog.ts";
import { LOG_MESSAGES } from "../../packages/core/src/modules/problem-report/domain/diagnostics/log-messages.catalog.ts";
import { NOTIFICATION_LOG_MESSAGES } from "../../packages/core/src/modules/problem-report/domain/diagnostics/notification-log-messages.catalog.ts";
import { loggedBy, loggedIn, sourcesUnder } from "./log-messages.mts";

const ALL_MESSAGES: ReadonlySet<string> = new Set([
  ...LOG_MESSAGES,
  ...AGENT_LOG_MESSAGES,
  ...COMMAND_LOG_MESSAGES,
  ...GIT_LOG_MESSAGES,
  ...FLOW_LOG_MESSAGES,
  ...NOTIFICATION_LOG_MESSAGES,
]);

const ROOT = join(import.meta.dirname, "../..");

const SOURCES = [
  "apps/desktop/src",
  "packages/core/src",
  "packages/db/src",
  "packages/host/src",
  "packages/logging/src",
  "packages/sdk/src",
];

const LEFT_OUT_OF_DIAGNOSTICS: ReadonlySet<string> = new Set([
  "activity",
  "renderer source",
  "test load query failed",
  "the fake team could not change its card",
]);

const NEST_LOGGER =
  "packages/core/src/modules/logging/services/nest-logger/nest-logger.service.ts";

const PASSES_A_MESSAGE_ON = [
  "packages/core/src/modules/logging/adapters/logger/pino-logger.adapter.ts",
  "packages/core/src/modules/logging/logging.service.ts",
  NEST_LOGGER,
  "packages/logging/src/logger.ts",
  "apps/desktop/src/main/renderer-log.ts",
  "apps/desktop/src/main/updater-logger.ts",
];

const MESSAGE_IN_A_VARIABLE = [
  "packages/core/src/modules/flow/adapters/flow-disk/fs-flow-disk.adapter.ts",
  "packages/core/src/modules/repo/repo.service.ts",
  "packages/core/src/modules/secret-store/adapters/secret-store/encrypted-file-secret-store.adapter.ts",
  "packages/core/src/modules/skill/adapters/claude-plugins/node-claude-plugins.adapter.ts",
  "packages/core/src/modules/skill/adapters/skill-disk/node-skill-disk.adapter.ts",
  "packages/core/src/modules/terminal/terminal.service.ts",
  "packages/core/src/modules/worktree/services/worktree-recreation/worktree-recreation.service.ts",
];

const logged = SOURCES.flatMap((folder) => sourcesUnder(join(ROOT, folder)))
  .map((file) => ({
    file: relative(ROOT, file).replaceAll("\\", "/"),
    messages: loggedIn(file),
  }))
  .filter(({ file }) => file !== NEST_LOGGER);

const CATALOG =
  "packages/core/src/modules/problem-report/domain/diagnostics/log-messages.catalog.ts";

const GUARD = "scripts/lint/log-messages.spec.mts";

function assertNone(found: readonly string[], toDo: string): void {
  assert.deepEqual(found, [], `${[toDo, ...found].join("\n  ")}\n`);
}

describe("the log messages a problem report may show", () => {
  it("name every message the code logs", () => {
    const missing = logged.flatMap(({ file, messages }) =>
      [...messages.literals]
        .filter(
          (message) =>
            !ALL_MESSAGES.has(message) && !LEFT_OUT_OF_DIAGNOSTICS.has(message),
        )
        .map((message) => `${file}: ${message}`),
    );

    assertNone(
      missing,
      `Add each message below to LOG_MESSAGES in ${CATALOG} so the diagnostics of a problem report show it, or to LEFT_OUT_OF_DIAGNOSTICS in ${GUARD} so they read "another message":`,
    );
  });

  it("name at least one message of every template the code logs", () => {
    const missing = logged.flatMap(({ file, messages }) =>
      messages.templates
        .filter(
          ({ pattern }) =>
            ![...ALL_MESSAGES].some((message) => pattern.test(message)),
        )
        .map(({ text }) => `${file}: ${text}`),
    );

    assertNone(
      missing,
      `Add every text each template below can log to LOG_MESSAGES in ${CATALOG}, so the diagnostics of a problem report show it:`,
    );
  });

  it("name no message the code no longer logs", () => {
    const inVariables = logged.filter(({ file }) =>
      MESSAGE_IN_A_VARIABLE.includes(file),
    );
    const stale = [...ALL_MESSAGES].filter(
      (message) =>
        !logged.some(
          ({ messages }) =>
            messages.literals.has(message) ||
            messages.templates.some(({ pattern }) => pattern.test(message)),
        ) && !inVariables.some(({ messages }) => messages.strings.has(message)),
    );

    assertNone(
      stale,
      `Remove each message below from LOG_MESSAGES in ${CATALOG}, or write it there as the code now logs it:`,
    );
  });

  it("are read everywhere, apart from the calls this spec knows", () => {
    const unread = logged
      .filter(({ messages }) => messages.unread)
      .map(({ file }) => file);

    const known = [...PASSES_A_MESSAGE_ON, ...MESSAGE_IN_A_VARIABLE].filter(
      (file) => file !== NEST_LOGGER,
    );

    assertNone(
      unread.filter((file) => !known.includes(file)),
      `Write the message of each log call in the call, as a text or a template. A file below that cannot goes in ${GUARD}: in MESSAGE_IN_A_VARIABLE when its messages are texts of the same file, then add them to LOG_MESSAGES in ${CATALOG}, or in PASSES_A_MESSAGE_ON when it logs what another file gives it:`,
    );
    assertNone(
      known.filter((file) => !unread.includes(file)),
      `Remove each file below from PASSES_A_MESSAGE_ON or MESSAGE_IN_A_VARIABLE in ${GUARD}: all its log messages can be read:`,
    );
  });
});

describe("loggedBy", () => {
  it("reads the text and the template of a log call", () => {
    const { literals, templates, unread } = loggedBy(
      [
        'this.logger.warn("it broke", { err });',
        'hostLogger?.info(\n  "it runs",\n);',
        "logger.error(`${name} stopped`, { code });",
      ].join("\n"),
    );

    assert.deepEqual([...literals], ["it broke", "it runs"]);
    assert.equal(templates[0]?.pattern.test("host stopped"), true);
    assert.equal(templates[0]?.pattern.test("host stopped twice"), false);
    assert.equal(unread, false);
  });

  it("says a message it cannot read is there", () => {
    for (const call of [
      "logger.warn(message);",
      'logger.warn(lost ? "lost" : "found");',
      'logger.warn("lost" + name);',
      "logger[LEVELS[level]](message);",
    ]) {
      assert.equal(loggedBy(call).unread, true, call);
    }
  });

  it("leaves what is no log call", () => {
    const { literals, unread } = loggedBy('changelog("a"); this.status("b");');

    assert.deepEqual([...literals], []);
    assert.equal(unread, false);
  });
});
