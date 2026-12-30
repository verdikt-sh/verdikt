import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HAND_WRITTEN_LOG_MESSAGES } from "../../packages/core/src/modules/problem-report/domain/diagnostics/log-messages.catalog.ts";
import { GENERATED_LOG_MESSAGES } from "../../packages/core/src/modules/problem-report/domain/diagnostics/log-messages.gen.ts";
import {
  GENERATE,
  GENERATED,
  generatedFrom,
  generatedOnDisk,
  loggingFiles,
  NEST_LOGGER,
} from "./generate-log-messages.mts";
import { loggedBy } from "./log-messages.mts";

const ALL_MESSAGES = [...GENERATED_LOG_MESSAGES, ...HAND_WRITTEN_LOG_MESSAGES];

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

const logged = loggingFiles();

const CATALOG =
  "packages/core/src/modules/problem-report/domain/diagnostics/log-messages.catalog.ts";

const GUARD = "scripts/lint/log-messages.spec.mts";

function assertNone(found: readonly string[], toDo: string): void {
  assert.deepEqual(found, [], `${[toDo, ...found].join("\n  ")}\n`);
}

describe("the log messages a problem report may show", () => {
  it(`are generated from the code: run ${GENERATE} after changing one`, () => {
    assert.ok(
      generatedOnDisk() === generatedFrom(logged),
      `${GENERATED} is not what the code logs. Run \`${GENERATE}\` and commit the file.`,
    );
  });

  it("name at least one message of every template the code logs", () => {
    const missing = logged.flatMap(({ file, messages }) =>
      messages.templates
        .filter(
          ({ pattern }) =>
            !ALL_MESSAGES.some((message) => pattern.test(message)),
        )
        .map(({ text }) => `${file}: ${text}`),
    );

    assertNone(
      missing,
      `Add every text each template below can log to HAND_WRITTEN_LOG_MESSAGES in ${CATALOG}, so the diagnostics of a problem report show it:`,
    );
  });

  it("name by hand only a message the generator cannot read", () => {
    const written = HAND_WRITTEN_LOG_MESSAGES.filter((message) =>
      logged.some(({ messages }) => messages.literals.has(message)),
    );

    assertNone(
      written,
      `Remove each message below from HAND_WRITTEN_LOG_MESSAGES in ${CATALOG}: a log call writes it whole, so \`${GENERATE}\` finds it:`,
    );
  });

  it("name by hand no message the code no longer logs", () => {
    const inVariables = logged.filter(({ file }) =>
      MESSAGE_IN_A_VARIABLE.includes(file),
    );
    const stale = HAND_WRITTEN_LOG_MESSAGES.filter(
      (message) =>
        !logged.some(({ messages }) =>
          messages.templates.some(({ pattern }) => pattern.test(message)),
        ) && !inVariables.some(({ messages }) => messages.strings.has(message)),
    );

    assertNone(
      stale,
      `Remove each message below from HAND_WRITTEN_LOG_MESSAGES in ${CATALOG}, or write it there as the code now logs it:`,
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
      `Write the message of each log call in the call, as a text or a template. A file below that cannot goes in ${GUARD}: in MESSAGE_IN_A_VARIABLE when its messages are texts of the same file, then add them to HAND_WRITTEN_LOG_MESSAGES in ${CATALOG}, or in PASSES_A_MESSAGE_ON when it logs what another file gives it:`,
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
