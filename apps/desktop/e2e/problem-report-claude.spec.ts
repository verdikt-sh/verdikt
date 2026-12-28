import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { fakeClaudePrints, reportStarts } from "./fake-claude-models.js";
import { type FakeGh, type FakeGhMode, fakeGhOf } from "./fake-gh.js";
import { withApp } from "./launch-app.js";
import { heading } from "./new-task-screen.js";
import { stubOpenExternal } from "./terminal-links.js";

const WORDS = "The sessions list is empty after a restart.";

const STEPS = "1. Open Verdikt.\n2. Quit it, then open it again.";

const LONG_MS = 60_000;

const DUPLICATE = {
  number: 213,
  title: "Sessions list empty after update",
  url: "https://github.com/verdikt-sh/verdikt/issues/213",
  body: "The list shows nothing.",
};

const WRITING = JSON.stringify({
  title: "Sessions list empty after a restart",
  type: "Bug",
  steps: STEPS,
  expected: "The list of sessions.",
  lead: "",
  queries: ["sessions list empty", "sessions restart", "empty list"],
});

const SAME = JSON.stringify({ duplicates: [DUPLICATE.number, 9999] });

type Answers = {
  writing?: string | null;
  comparing?: string | null;
  reportDelayMs?: number;
};

async function withClaude(
  mode: FakeGhMode,
  answers: Answers,
  use: (page: Page, gh: FakeGh) => Promise<void>,
): Promise<void> {
  const userData = test.info().outputPath("user-data");
  const gh = fakeGhOf(userData);
  gh.answer(mode);
  gh.find([DUPLICATE]);
  await withApp(
    userData,
    async (app) => {
      await stubOpenExternal(app);
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      await use(page, gh);
    },
    {
      env: fakeClaudePrints({
        writing: WRITING,
        comparing: SAME,
        reportDelayMs: 0,
        ...answers,
      }),
    },
  );
}

async function reviewed(page: Page): Promise<Locator> {
  await page
    .getByRole("button", { name: "Report a problem", exact: true })
    .click();
  await page.getByRole("textbox", { name: "What happened?" }).fill(WORDS);
  await expect(page.getByText("an agent, from your text")).toBeVisible();
  await page.getByRole("button", { name: "Review", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Review the issue" });
  await expect(dialog.getByRole("textbox", { name: "Title" })).toBeVisible();
  return dialog;
}

function create(dialog: Locator): Locator {
  return dialog.getByRole("button", { name: /^Create issue/u });
}

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function writingStopped(page: Page, leave: () => Promise<void>) {
  await expect.poll(() => reportStarts()).toHaveLength(1);
  const [{ pid } = { pid: 0 }] = reportStarts();
  expect(runs(pid)).toBe(true);
  await leave();
  await expect.poll(() => runs(pid)).toBe(false);
  expect(reportStarts()).toHaveLength(1);
  await expect(page.getByText("An agent is writing…")).toHaveCount(0);
}

test("Claude writes the issue from the words and finds its duplicates, and gh posts what the review showed", async () => {
  await withClaude("signed-in", {}, async (page, gh) => {
    const dialog = await reviewed(page);
    const steps = dialog.getByRole("textbox", { name: "Steps to reproduce" });
    await expect(steps).toHaveValue(new RegExp("Quit it, then open it", "u"));

    await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
      "Sessions list empty after a restart",
    );
    await expect(
      dialog.getByRole("textbox", { name: "What happened" }),
    ).toHaveValue(WORDS);
    const duplicates = dialog.getByRole("region", {
      name: "Possible duplicates",
    });
    await expect(duplicates.getByRole("link")).toHaveCount(1);
    await expect(
      duplicates.getByRole("link", { name: `#213 ${DUPLICATE.title}` }),
    ).toHaveAttribute("href", DUPLICATE.url);
    await expectNoAccessibilityViolations(page, { electron: true });
    expect(gh.searches().toSorted()).toEqual([
      "issue --state=closed --search=sessions restart",
      "issue --state=open --search=sessions list empty",
      "pr --state=open --search=empty list",
    ]);

    await create(dialog).click();
    await expect(dialog).toHaveCount(0);
    const [issue] = gh.issues();
    expect(issue?.args).toContain(
      "--title=Sessions list empty after a restart",
    );
    expect(issue?.stdin).toContain(`### What happened\n\n${WORDS}`);
    expect(issue?.stdin).toContain(
      "### Possible duplicates\n\n_Added by an agent._\n\n- #213\n",
    );
    expect(issue?.stdin).not.toContain(DUPLICATE.title);
  });
});

test("the Claude that writes has no tool, no project and no MCP server", async () => {
  await withClaude("signed-in", {}, async (page) => {
    const dialog = await reviewed(page);
    await expect(
      dialog.getByRole("textbox", { name: "Steps to reproduce" }),
    ).toBeVisible();

    const starts = reportStarts();
    expect(starts).toHaveLength(2);
    for (const { args, cwd } of starts) {
      expect(cwd).toBe("/");
      expect(args[args.indexOf("--tools") + 1]).toBe("");
      expect(args).toEqual(
        expect.arrayContaining([
          "--safe-mode",
          "--setting-sources",
          "--strict-mcp-config",
          "--no-session-persistence",
        ]),
      );
    }
  });
});

test("what the user edits while Claude writes stays theirs, and the duplicates can be removed", async () => {
  await withClaude("signed-in", { reportDelayMs: 5000 }, async (page, gh) => {
    const dialog = await reviewed(page);
    await expect(dialog.getByText("An agent is writing…")).toBeVisible();
    await expect(create(dialog)).toBeDisabled();
    await expectNoAccessibilityViolations(page, { electron: true });
    await dialog.getByRole("textbox", { name: "Title" }).fill("My title");

    await expect(
      dialog.getByRole("textbox", { name: "Steps to reproduce" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(
      "My title",
    );
    await dialog
      .getByRole("button", { name: "Remove possible duplicates" })
      .click();
    await create(dialog).click();
    await expect(dialog).toHaveCount(0);
    expect(gh.issues()[0]?.args).toContain("--title=My title");
    expect(gh.issues()[0]?.stdin).not.toContain("Possible duplicates");
  });
});

test("the words go as they are when Claude fails", async () => {
  await withClaude("signed-in", { writing: null }, async (page, gh) => {
    const dialog = await reviewed(page);
    await expect(
      dialog.getByText(/The agent couldn't write it/u),
    ).toBeVisible();
    await create(dialog).click();

    await expect(dialog).toHaveCount(0);
    expect(gh.issues()[0]?.stdin).toContain(WORDS);
    expect(gh.issues()[0]?.stdin).not.toContain("Added by an agent");
  });
});

test("Claude still writes without gh, but the review says nothing was searched", async () => {
  await withClaude("signed-out", {}, async (page, gh) => {
    const dialog = await reviewed(page);

    await expect(
      dialog.getByText(/duplicates were not searched/u),
    ).toBeVisible();
    await expect(
      dialog.getByRole("textbox", { name: "Steps to reproduce" }),
    ).toBeVisible();
    expect(gh.searches()).toEqual([]);
  });
});

test("Send as is stops Claude, for this report only", async () => {
  await withClaude(
    "signed-in",
    { reportDelayMs: LONG_MS },
    async (page, gh) => {
      const dialog = await reviewed(page);
      await writingStopped(page, () =>
        dialog.getByRole("button", { name: "Send as is" }).click(),
      );
      await create(dialog).click();

      await expect(dialog).toHaveCount(0);
      expect(gh.issues()[0]?.stdin).not.toContain("Added by an agent");
      await page
        .getByRole("button", { name: "Report a problem", exact: true })
        .click();
      await expect(page.getByText("an agent, from your text")).toBeVisible();
    },
  );
});

test("leaving the review stops Claude", async () => {
  await withClaude("signed-in", { reportDelayMs: LONG_MS }, async (page) => {
    const dialog = await reviewed(page);
    await writingStopped(page, () => page.keyboard.press("Escape"));

    await expect(dialog).toHaveCount(0);
  });
});
