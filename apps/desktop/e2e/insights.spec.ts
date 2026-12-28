import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { APP_URL, connectedApp, EMAIL, insightsRow } from "./server-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

const LEA = "0193f5a0-7c1e-7a00-8000-0000000000a1";

const GONE = "0193f5a0-7c1e-7a00-8000-0000000000a2";

const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number): string {
  return new Date(Date.now() - days * DAY_MS).toISOString();
}

const FRICTIONS: TestServerScript["insights"]["frictions"] = [
  {
    id: "f1",
    sentence: "The `pnpm check` gate takes nine minutes.",
    taskTitle: "Rate card export",
    repo: "platform",
    memberId: LEA,
    memberName: "Léa Moreau",
    at: daysAgo(1),
  },
  {
    id: "f2",
    sentence: "No doc says how to seed the database.",
    taskTitle: null,
    repo: "widget",
    memberId: GONE,
    memberName: null,
    at: daysAgo(20),
  },
];

const DISK = { total: 200_000_000_000, free: 158_200_000_000 };

const FIGURES = {
  cpuMedian: 180,
  cpuPeak: 410,
  memoryPeak: 3_400_000_000,
};

const READ_BY_AN_ADMIN: TestServerScript = {
  ...NORTHWIND,
  features: ["insights"],
  accounts: [{ email: EMAIL, password: "correct-horse", role: "admin" }],
  members: [
    {
      id: LEA,
      name: "Léa Moreau",
      email: "lea@northwind.dev",
      role: "member",
      deviceCount: 1,
    },
  ],
  insights: {
    ...NORTHWIND.insights,
    frictions: FRICTIONS,
    conversations: {
      conversations: 11,
      tasks: 5,
      storedBytes: 1_024_000_000,
      averageBytes: 93_090_909,
      byMember: [
        {
          memberId: LEA,
          name: "Léa Moreau",
          conversations: 11,
          tasks: 5,
          bytes: 1_024_000_000,
        },
      ],
      byRepo: [
        { repo: "platform", conversations: 10, tasks: 4, bytes: 1_000_000_000 },
        { repo: null, conversations: 1, tasks: 1, bytes: 24_000_000 },
      ],
    },
    comments: {
      threads: 4,
      previousThreads: 8,
      comments: 10,
      open: 1,
      documents: 1,
      byMember: [
        { memberId: LEA, name: "Léa Moreau", threads: 4, comments: 10 },
      ],
      byDocument: [
        {
          taskId: "rate-card",
          taskTitle: "Rate card export",
          path: "docs/plan.md",
          repo: "platform",
          threads: 4,
          open: 1,
          lastAt: daysAgo(1),
        },
      ],
    },
    skills: {
      skills: [
        {
          skill: "northwind:review",
          level: "org",
          uses: 12,
          members: 2,
          byPerson: 10,
          byFlow: 2,
          byAgent: 0,
        },
        {
          skill: "seed-database",
          level: "repo",
          uses: 3,
          members: 1,
          byPerson: 0,
          byFlow: 0,
          byAgent: 3,
        },
      ],
      flows: [
        {
          flow: "northwind:feature",
          steps: 4,
          starts: 2,
          members: 1,
          reachedLast: 1,
        },
      ],
    },
    overview: {
      tiles: {
        skillUses: { current: 15, previous: 10 },
        flowStarts: { current: 2, previous: 0 },
        frictions: { current: 2, previous: 4 },
        conversations: { current: 11, previous: 11 },
        comments: { current: 10, previous: 5 },
      },
      perDay: Array.from({ length: 30 }, (_, index) => ({
        day: daysAgo(29 - index).slice(0, 10),
        uses: index % 7,
      })),
      topSkills: [
        { skill: "northwind:review", level: "org", uses: 12 },
        { skill: "seed-database", level: "repo", uses: 3 },
      ],
      latestFrictions: FRICTIONS,
      stored: { bytes: 41_800_000_000, disk: DISK },
    },
    load: {
      sharing: [
        {
          memberId: LEA,
          name: "Léa Moreau",
          state: "shares",
          lastHour: daysAgo(1),
        },
        {
          memberId: "m2",
          name: "Sam Roy",
          state: "does-not-share",
          lastHour: null,
        },
        { memberId: "m3", name: "Ana Díaz", state: "unknown", lastHour: null },
      ],
      tasks: [
        {
          taskId: "t1",
          title: "Rate card export",
          repo: "platform",
          ...FIGURES,
        },
      ],
      repos: [{ repo: "platform", ...FIGURES }],
      byVersion: [{ version: "0.6.0", hours: 12, ...FIGURES }],
      byCommit: [
        {
          commit: "1f0c9e7d55aa81b2",
          hours: 4,
          lastSeenAt: daysAgo(1),
          ...FIGURES,
        },
      ],
    },
    storage: {
      total: 41_800_000_000,
      disk: DISK,
      perMonth: 13_600_000_000,
      curve: Array.from({ length: 30 }, (_, index) => ({
        day: daysAgo(29 - index).slice(0, 10),
        bytes: 28_650_000_000 + index * 453_448_275,
      })),
      kinds: [
        { kind: "conversations", bytes: 38_400_000_000, count: 900 },
        { kind: "documents", bytes: 3_100_000_000, count: 400 },
        { kind: "comments", bytes: 215_000_000, count: 3_000 },
        { kind: "frictions", bytes: 4_000_000, count: 120 },
        { kind: "skill-uses", bytes: 80_000_000, count: 9_000 },
        { kind: "load", bytes: 1_000_000, count: 700 },
      ].map((kind) => ({
        ...kind,
        percent: null,
        runningOut: false,
        policy: { keep: true, maxAgeDays: null, maxBytes: null, revision: 1 },
      })),
    },
  },
};

function withInsights(
  changes: Partial<TestServerScript["insights"]>,
): TestServerScript {
  return {
    ...READ_BY_AN_ADMIN,
    insights: { ...READ_BY_AN_ADMIN.insights, ...changes },
  };
}

const DELETES: TestServerScript = withInsights({
  leaving: { bytes: 17_300_000_000, count: 812 },
});

function insights(page: Page): Locator {
  return page.getByRole("main", { name: "Insights" });
}

function withServer(
  script: TestServerScript,
  use: (
    page: Page,
    app: ElectronApplication,
    server: TestServer,
  ) => Promise<void>,
): Promise<void> {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(script);
  return withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.getByRole("link", { name: "Back to app" }).click();
      await use(page, app, server);
    },
    { env: server.env },
  );
}

async function openInsights(page: Page): Promise<void> {
  await insightsRow(page).click();
  await expect(insights(page)).toBeVisible();
}

async function openOverview(page: Page): Promise<void> {
  await openInsights(page);
  await insights(page).getByRole("tab", { name: "Overview" }).click();
}

async function openStorage(page: Page): Promise<Locator> {
  await openInsights(page);
  await insights(page).getByRole("tab", { name: "Storage" }).click();
  const kept = insights(page).getByRole("table", {
    name: "What the server keeps",
  });
  await expect(kept).toBeVisible();
  return kept;
}

async function keepConversationsFor(
  page: Page,
  { kept, age }: { kept: Locator; age: string },
): Promise<void> {
  await kept.getByRole("combobox", { name: /^Conversations for/u }).click();
  await page.getByRole("option", { name: age }).click();
}

function keepsFor(kept: Locator, age: string): Locator {
  return kept.getByRole("combobox", { name: `Conversations for ${age}` });
}

async function typeInsights(
  page: Page,
  app: ElectronApplication,
): Promise<Locator> {
  await sendKeys(app, shortcut("command-menu"));
  const menu = page.getByRole("dialog", { name: "Command menu" });
  await menu.getByRole("combobox").fill("insights");
  return menu.getByRole("option", { name: /^Insights/u });
}

test("an admin opens Insights from the organization menu, filters and searches the frictions", async () => {
  await withServer(READ_BY_AN_ADMIN, async (page) => {
    await openInsights(page);
    const main = insights(page);
    await main.getByRole("tab", { name: "Frictions" }).click();
    await expect(main.getByText("2 frictions")).toBeVisible();
    await expect(main.getByText("Rate card export")).toBeVisible();
    await expect(
      main.getByRole("cell", { name: "Former member" }).first(),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });

    await main.getByRole("combobox", { name: /^Period/u }).click();
    await page.getByRole("option", { name: "Last 7 days" }).click();
    await expect(main.getByText("1 friction", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/period=7d/u);

    await main.getByRole("combobox", { name: /^Repo/u }).click();
    await page.getByRole("option", { name: "widget" }).click();
    await expect(main.getByText("No friction matches").first()).toBeVisible();

    await main.getByRole("combobox", { name: /^Repo/u }).click();
    await page.getByRole("option", { name: "All" }).click();
    await main.getByRole("combobox", { name: /^Period/u }).click();
    await page.getByRole("option", { name: "Last 30 days" }).click();
    await main.getByRole("textbox", { name: "Search frictions" }).fill("seed");
    await expect(main.getByText("1 friction", { exact: true })).toBeVisible();
    await expect(
      main.getByText("No doc says how to seed the database."),
    ).toBeVisible();
    await expect(page).toHaveURL(/search=seed/u);
  });
});

test("an admin opens on their costs, and goes from the overview to the skills and the frictions", async () => {
  await withServer(READ_BY_AN_ADMIN, async (page) => {
    await openInsights(page);
    const main = insights(page);
    await expect(main.getByRole("tab", { name: "Costs" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(main.getByText("No work in this period.")).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });
    await main.getByRole("tab", { name: "Overview" }).click();

    await expect(main.getByRole("group", { name: "Skill uses" })).toContainText(
      "+50% vs previous period",
    );
    await expect(
      main.getByRole("group", { name: "Flow runs" }),
    ).not.toContainText("previous period");
    await expect(
      main
        .getByRole("list", { name: "Skill uses per day" })
        .getByRole("listitem"),
    ).toHaveCount(30);
    await expectNoAccessibilityViolations(page, { electron: true });

    await main.getByRole("link", { name: "Most used skills" }).click();
    await expect(
      main.getByRole("tab", { name: "Skills & flows" }),
    ).toHaveAttribute("aria-selected", "true");

    await main.getByRole("tab", { name: "Overview" }).click();
    await main.getByRole("link", { name: "Latest frictions" }).click();
    await expect(main.getByText("2 frictions")).toBeVisible();
    await expect(page).toHaveURL(/tab=frictions/u);
  });
});

test("an admin reads the skills and the flows, and filters them by level and by caller", async () => {
  await withServer(READ_BY_AN_ADMIN, async (page) => {
    await openInsights(page);
    const main = insights(page);
    await main.getByRole("tab", { name: "Skills & flows" }).click();

    await expect(main.getByText("northwind:review")).toBeVisible();
    await expect(
      main.getByRole("row", { name: /northwind:feature/u }),
    ).toContainText("50%");
    await expectNoAccessibilityViolations(page, { electron: true });

    await main.getByRole("combobox", { name: /^Level/u }).click();
    await page.getByRole("option", { name: "Repo" }).click();
    await expect(main.getByText("northwind:review")).toHaveCount(0);
    await expect(main.getByText("seed-database")).toBeVisible();
    await expect(page).toHaveURL(/level=repo/u);

    await main.getByRole("combobox", { name: /^Level/u }).click();
    await page.getByRole("option", { name: "All" }).click();
    await main.getByRole("combobox", { name: /^Called by/u }).click();
    await page.getByRole("option", { name: "A flow" }).click();
    await expect(main.getByText("northwind:review")).toBeVisible();
    await expect(main.getByText("seed-database")).toHaveCount(0);
    await expect(page).toHaveURL(/caller=flow/u);
  });
});

test("an admin reads the conversations and the comments, and no figure once a filter leaves none", async () => {
  await withServer(READ_BY_AN_ADMIN, async (page) => {
    await openInsights(page);
    const main = insights(page);

    await main.getByRole("tab", { name: "Conversations" }).click();
    await expect(
      main.getByRole("group", { name: "Copied to the server" }),
    ).toContainText("1 GB");
    await expect(main.getByText("Unknown repo")).toBeVisible();
    await expectNoAccessibilityViolations(page, { electron: true });

    await main.getByRole("tab", { name: "Comments" }).click();
    await expect(
      main.getByRole("group", { name: "Comment threads" }),
    ).toContainText("50% vs previous period");
    await expect(main.getByText("plan.md")).toBeVisible();
    await expect(page).toHaveURL(/tab=comments/u);
    await expectNoAccessibilityViolations(page, { electron: true });

    await main.getByRole("combobox", { name: /^Repo/u }).click();
    await page.getByRole("option", { name: "widget" }).click();
    await expect(main.getByText("No comment matches").first()).toBeVisible();

    await main.getByRole("tab", { name: "Conversations" }).click();
    await expect(
      main.getByText("No conversation matches").first(),
    ).toBeVisible();
  });
});

test("an admin reads who shares their load, and what the repos and the tasks take", async () => {
  await withServer(READ_BY_AN_ADMIN, async (page) => {
    await openInsights(page);
    const main = insights(page);
    await main.getByRole("tab", { name: "Load" }).click();

    const sharing = main.getByRole("table", { name: "Who shares" });
    await expect(
      sharing.getByRole("row", { name: /Léa Moreau/u }),
    ).toContainText("Shares");
    await expect(sharing.getByRole("row", { name: /Sam Roy/u })).toContainText(
      "Does not share",
    );
    await expect(sharing.getByRole("row", { name: /Ana Díaz/u })).toContainText(
      "Not known yet",
    );
    for (const [table, row] of [
      ["Repos", /platform/u],
      ["Tasks", /Rate card export/u],
      ["By Verdikt version", /0\.6\.0/u],
      ["By commit", /1f0c9e7/u],
    ] as const) {
      await expect(
        main
          .getByRole("table", { name: table })
          .getByRole("row", { name: row }),
      ).toContainText("180%");
    }
    await expectNoAccessibilityViolations(page, { electron: true });
  });
});

test("an admin sees who shares, and that no load came yet", async () => {
  const { load } = READ_BY_AN_ADMIN.insights;
  await withServer(
    withInsights({
      load: load && {
        ...load,
        tasks: [],
        repos: [],
        byVersion: [],
        byCommit: [],
      },
    }),
    async (page) => {
      await openInsights(page);
      const main = insights(page);
      await main.getByRole("tab", { name: "Load" }).click();

      await expect(main.getByText("No load yet")).toBeVisible();
      await expect(
        main.getByRole("table", { name: "Who shares" }),
      ).toBeVisible();
      await expect(main.getByRole("table", { name: "Tasks" })).toHaveCount(0);
      await expectNoAccessibilityViolations(page, { electron: true });
    },
  );
});

test("an admin reads what the server stores, and cannot narrow it to a repo or a member", async () => {
  await withServer(READ_BY_AN_ADMIN, async (page) => {
    await openOverview(page);
    const main = insights(page);
    await expect(
      main.getByRole("group", { name: "Stored on the server" }),
    ).toContainText("of 200 GB on its disk");

    await main.getByRole("tab", { name: "Storage" }).click();
    await expect(
      main.getByText("41.8 GB today, about 13.6 GB more each month"),
    ).toBeVisible();
    await expect(
      main.getByText("158.2 GB free on the server's disk of 200 GB"),
    ).toBeVisible();
    await expect(main.getByRole("figure")).toContainText("41.8 GB");
    await expect(
      main.getByRole("table", { name: "By kind" }).getByRole("row"),
    ).toHaveCount(6);
    await expect(page).toHaveURL(/tab=storage/u);
    await expectNoAccessibilityViolations(page, { electron: true });

    for (const name of ["Repo All", "Member All"]) {
      await expect(main.getByRole("combobox", { name })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }
    await main.getByRole("combobox", { name: "Repo All" }).hover();
    await expect(page.getByRole("tooltip")).toHaveText(
      "Storage covers every repo and member",
    );
  });
});

test("an admin sets what the server keeps at once when the change deletes nothing", async () => {
  await withServer(READ_BY_AN_ADMIN, async (page) => {
    const kept = await openStorage(page);

    await keepConversationsFor(page, { kept, age: "1 year" });

    await expect(keepsFor(kept, "1 year")).toBeVisible();
    await expect(
      kept.getByRole("row", { name: /^Conversations/u }),
    ).toHaveAttribute("aria-busy", "false");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await insights(page).getByRole("tab", { name: "Overview" }).click();
    await insights(page).getByRole("tab", { name: "Storage" }).click();
    await expect(keepsFor(kept, "1 year")).toBeVisible();
  });
});

test("an admin confirms a change that deletes, or cancels it, and stops keeping a kind", async () => {
  await withServer(DELETES, async (page) => {
    const kept = await openStorage(page);

    await keepConversationsFor(page, { kept, age: "90 days" });
    const limit = page.getByRole("dialog", {
      name: "Keep conversations for 90 days?",
    });
    await expect(limit).toContainText(
      "This deletes the conversations older than 90 days: about 17.3 GB, for every member.",
    );
    await expectNoAccessibilityViolations(page, { electron: true });
    await limit.getByRole("button", { name: "Cancel" }).click();
    await expect(limit).toHaveCount(0);
    await expect(keepsFor(kept, "Forever")).toBeVisible();

    await keepConversationsFor(page, { kept, age: "90 days" });
    await limit.getByRole("button", { name: /^Delete and apply/u }).click();
    await expect(limit).toHaveCount(0);
    await expect(keepsFor(kept, "90 days")).toBeVisible();

    const keepFrictions = kept.getByRole("switch", { name: "Keep frictions" });
    await keepFrictions.click();
    await page
      .getByRole("dialog", { name: "Stop keeping frictions?" })
      .getByRole("button", { name: /^Delete and apply/u })
      .click();
    await expect(keepFrictions).not.toBeChecked();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test("an admin is asked again when another one changed the setting under the confirmation", async () => {
  await withServer(DELETES, async (page, _app, server) => {
    const kept = await openStorage(page);
    await keepConversationsFor(page, { kept, age: "90 days" });
    const dialog = page.getByRole("dialog", {
      name: "Keep conversations for 90 days?",
    });
    await expect(dialog).toBeVisible();
    const { storage } = READ_BY_AN_ADMIN.insights;
    server.write(
      withInsights({
        leaving: { bytes: 30_000_000_000, count: 900 },
        storage: storage && {
          ...storage,
          kinds: storage.kinds.map((stored) =>
            stored.kind === "conversations"
              ? {
                  ...stored,
                  policy: {
                    ...stored.policy,
                    maxBytes: 40_000_000_000,
                    revision: 2,
                  },
                }
              : stored,
          ),
        },
      }),
    );

    await dialog.getByRole("button", { name: /^Delete and apply/u }).click();

    await expect(dialog).toContainText(
      "Someone changed this setting meanwhile. This deletes the conversations older than 90 days: about 30 GB, for every member.",
    );
    await dialog.getByRole("button", { name: /^Delete and apply/u }).click();
    await expect(dialog).toHaveCount(0);
    await expect(keepsFor(kept, "90 days")).toBeVisible();
    await expect(
      kept.getByRole("combobox", { name: "Conversations up to 40 GB" }),
    ).toBeVisible();
  });
});

test("an admin opens Insights from the command menu, in the dark theme too", async () => {
  await withServer(READ_BY_AN_ADMIN, async (page, app) => {
    const entry = await typeInsights(page, app);
    await entry.click();
    await insights(page).getByRole("tab", { name: "Overview" }).click();

    await expect(insights(page).getByText("Skill uses per day")).toBeVisible();
    await page.emulateMedia({ colorScheme: "dark" });
    await expectNoAccessibilityViolations(page, { electron: true });
  });
});

test("a member finds their own costs in Insights, and nothing else, on a server that gives them no part of the rest", async () => {
  await withServer(
    { ...READ_BY_AN_ADMIN, accounts: NORTHWIND.accounts },
    async (page) => {
      await openInsights(page);
      await expect(
        insights(page).getByText("No work in this period."),
      ).toBeVisible();
      await expect(page.getByText("Northwind · Your work")).toBeVisible();
      await expect(insights(page).getByRole("tab")).toHaveCount(0);
    },
  );
});

test("a member reads their own part of every tab but the storage, whatever the address asks", async () => {
  await withServer(
    {
      ...READ_BY_AN_ADMIN,
      features: ["insights", "insights-mine"],
      accounts: NORTHWIND.accounts,
    },
    async (page, app) => {
      const entry = await typeInsights(page, app);
      await entry.click();
      const tabs = insights(page).getByRole("tab");
      await expect(tabs).toHaveText([
        "Costs",
        "Overview",
        "Skills & flows",
        "Frictions",
        "Conversations",
        "Comments",
        "Load",
      ]);

      await tabs.filter({ hasText: "Overview" }).click();
      await expect(page.getByText("Northwind · Your work")).toBeVisible();
      await expect(
        insights(page).getByText("Skill uses per day"),
      ).toBeVisible();
      await expect(
        insights(page).getByText("Stored on the server"),
      ).toHaveCount(0);
      await expect(
        insights(page).getByRole("combobox", { name: /^Member/u }),
      ).toHaveCount(0);

      await page.goto(`${APP_URL}insights?tab=frictions&member=${LEA}`);
      await expect(insights(page).getByText("No frictions yet")).toBeVisible();

      await page.goto(`${APP_URL}insights?tab=storage`);
      await expect(
        insights(page).getByText("No work in this period."),
      ).toBeVisible();
    },
  );
});

test("Insights say a server too old for them has to be updated", async () => {
  await withServer({ ...READ_BY_AN_ADMIN, features: [] }, async (page) => {
    await openOverview(page);

    await expect(
      insights(page).getByText("This server has no Insights yet"),
    ).toBeVisible();
    await expect(insights(page)).toContainText("An admin has to update it");
  });
});
