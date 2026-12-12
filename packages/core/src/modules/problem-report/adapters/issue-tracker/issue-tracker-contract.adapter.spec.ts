import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FakeIssueTrackerAdapter } from "@repo/core/modules/problem-report/adapters/issue-tracker/fake-issue-tracker.adapter";
import { GhIssueTrackerAdapter } from "@repo/core/modules/problem-report/adapters/issue-tracker/gh-issue-tracker.adapter";
import type { IssueTrackerPort } from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.port";
import {
  GhNotSignedInException,
  IssueSearchFailedException,
  ProblemReportNotSentException,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.exceptions";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

const ISSUE = { title: "It broke", body: "### What happened\n\nIt broke\n" };
const URL = "https://github.com/verdikt-sh/verdikt/issues/42";

const closing: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closing.splice(0)) {
    await close();
  }
});

async function ghThat(body: string | null, timeoutMs = 10_000) {
  const root = await mkdtemp(join(tmpdir(), "verdikt-gh-"));
  const bin = join(root, "bin");
  await mkdir(bin);
  if (body !== null) {
    await writeFile(
      join(bin, "gh"),
      [
        "#!/bin/sh",
        `printf '%s|' "$GH_PROMPT_DISABLED" "$@" > '${root}/args'`,
        body,
        "",
      ].join("\n"),
    );
    await chmod(join(bin, "gh"), 0o755);
  }
  const bed = await bootRealProcessService({
    launchEnv: { PATH: body === null ? bin : `${bin}:/usr/bin:/bin` },
  });
  closing.push(async () => {
    await bed.close();
    await rm(root, { recursive: true, force: true });
  });
  const logger = new FakeLoggerAdapter();
  return {
    root,
    logger,
    tracker: new GhIssueTrackerAdapter({
      processes: bed.service,
      logger,
      timeoutMs,
    }),
  };
}

describe.each<{
  name: string;
  signedIn: () => Promise<IssueTrackerPort>;
  signedOut: () => Promise<IssueTrackerPort>;
}>([
  {
    name: "GhIssueTrackerAdapter",
    signedIn: async () =>
      (await ghThat(`cat > /dev/null; echo '${URL}'`)).tracker,
    signedOut: async () =>
      (await ghThat('[ "$1" = auth ] && exit 1; exit 4')).tracker,
  },
  {
    name: "FakeIssueTrackerAdapter",
    signedIn: () => Promise.resolve(new FakeIssueTrackerAdapter()),
    signedOut: () => Promise.resolve(new FakeIssueTrackerAdapter(false)),
  },
])("$name keeps the issue tracker port's contract", (created) => {
  it("creates an issue and gives its number and its address", async () => {
    const tracker = await created.signedIn();

    await expect(tracker.signedIn()).resolves.toBe(true);
    const issue = await tracker.create(ISSUE);
    expect(issue.number).toBeGreaterThan(0);
    expect(issue.url).toBe(
      `https://github.com/verdikt-sh/verdikt/issues/${issue.number}`,
    );
  });

  it("refuses to search without an account", async () => {
    const signedOut = await created.signedOut();

    await expect(
      signedOut.search({ query: "x", among: "open-issues" }),
    ).rejects.toThrow(IssueSearchFailedException);
  });

  it("refuses to create one without an account", async () => {
    const tracker = await created.signedOut();

    await expect(tracker.signedIn()).resolves.toBe(false);
    await expect(tracker.create(ISSUE)).rejects.toThrow(GhNotSignedInException);
  });
});

describe("GhIssueTrackerAdapter", () => {
  const FOUND = [
    { number: 7, title: "Stuck", url: URL.replace("42", "7"), body: "b" },
  ];

  it.each([
    ["open-issues", "issue|list", "open"],
    ["closed-issues", "issue|list", "closed"],
    ["open-pull-requests", "pr|list", "open"],
  ] as const)(
    "searches the %s, read only",
    async (...[among, command, state]) => {
      const { tracker, root } = await ghThat(`echo '${JSON.stringify(FOUND)}'`);

      await expect(
        tracker.search({ query: "terminal freeze", among }),
      ).resolves.toEqual([{ ...FOUND[0], among }]);
      expect(await readFile(join(root, "args"), "utf8")).toBe(
        `1|${command}|-R|github.com/verdikt-sh/verdikt|--state=${state}|--search=terminal freeze|--limit=5|--json=number,title,url,body|`,
      );
    },
  );

  it("searches plain words, whatever it is given", async () => {
    const { tracker, root } = await ghThat("echo '[]'");

    await tracker.search({
      query: '--web repo:other/one "$(id)" é -crash host-side',
      among: "open-issues",
    });

    expect(await readFile(join(root, "args"), "utf8")).toContain(
      "|--search=web repo other one id é crash host-side|",
    );
  });

  it("does not start gh to search nothing", async () => {
    const { tracker } = await ghThat("exit 1");

    await expect(
      tracker.search({ query: "-- ?", among: "open-issues" }),
    ).resolves.toEqual([]);
  });

  it.each([
    ["fails", "echo '[]'; exit 1"],
    ["answers something else", "echo nothing"],
    [
      "answers an address elsewhere",
      `echo '[{"number":1,"title":"","url":"https://evil.example/1","body":""}]'`,
    ],
  ])("says the search failed when gh %s", async (_case, body) => {
    const { tracker } = await ghThat(body);

    await expect(
      tracker.search({ query: "x", among: "open-issues" }),
    ).rejects.toThrow(IssueSearchFailedException);
  });

  it("asks about the active account of github.com, without a prompt", async () => {
    const { tracker, root } = await ghThat("exit 0");

    await tracker.signedIn();

    expect(await readFile(join(root, "args"), "utf8")).toBe(
      "1|auth|status|--active|--hostname|github.com|",
    );
  });

  it("gives gh the title and the body exactly, a title that looks like an option included", async () => {
    const { tracker, root } = await ghThat(
      `cat > "$(dirname "$0")/../body"; echo '${URL}'`,
    );
    const body = `It's "quoted" $HOME \`x\` é 🎉\n${"long ".repeat(20_000)}\n\n`;

    await expect(tracker.create({ title: "--web -x", body })).resolves.toEqual({
      number: 42,
      url: URL,
    });

    expect(await readFile(join(root, "args"), "utf8")).toBe(
      "1|issue|create|-R|github.com/verdikt-sh/verdikt|--title=--web -x|--body-file|-|",
    );
    expect(await readFile(join(root, "body"), "utf8")).toBe(body);
  });

  it("is signed out when gh is not on this device", async () => {
    const { tracker, logger } = await ghThat(null);

    await expect(tracker.signedIn()).resolves.toBe(false);
    expect(logger.messages("warn")).toEqual(["gh did not start"]);
    await expect(tracker.create(ISSUE)).rejects.toThrow(
      ProblemReportNotSentException,
    );
  });

  it.each([
    ["fails", { body: "echo 'secret title' >&2; exit 1", timeoutMs: 10_000 }],
    [
      "answers no address",
      { body: "cat > /dev/null; echo done", timeoutMs: 10_000 },
    ],
    ["does not answer in time", { body: "sleep 60", timeoutMs: 50 }],
  ])(
    "says the issue was not sent when gh %s, without its output in the log",
    async (_case, { body, timeoutMs }) => {
      const { tracker, logger } = await ghThat(body, timeoutMs);

      await expect(tracker.create(ISSUE)).rejects.toThrow(
        ProblemReportNotSentException,
      );
      expect(logger.messages("warn")).toEqual(["gh did not create the issue"]);
      expect(JSON.stringify(logger)).not.toContain("secret title");
    },
  );

  it.each([
    ["does not answer in time", "sleep 60", 50],
    ["breaks", "echo 'the secret' >&2; exit 2", 10_000],
  ] as const)(
    "is signed out when gh %s, and says so in the log",
    async (...[, body, timeoutMs]) => {
      const { tracker, logger } = await ghThat(body, timeoutMs);

      await expect(tracker.signedIn()).resolves.toBe(false);
      expect(logger.messages("warn")).toEqual([
        "gh did not say whether it is signed in",
      ]);
      expect(JSON.stringify(logger)).not.toContain("the secret");
    },
  );

  it("says nothing in the log when gh is plainly signed out", async () => {
    const { tracker, logger } = await ghThat("exit 1");

    await expect(tracker.signedIn()).resolves.toBe(false);
    expect(logger.entries).toEqual([]);
  });
});
