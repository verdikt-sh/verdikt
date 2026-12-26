import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";
import {
  htmlFrame,
  openFiles,
  reader,
  tab,
  taskDocumentRow,
  taskPanel,
} from "./reader-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";

const LONG_LINE = `const wide = "${"0123456789".repeat(40)}";`;

const LONG_NAME = `${"a-summary-with-a-long-name-".repeat(5)}end.md`;

const ASKED = `description: Try each way from the same start, then keep one
version: 2
steps:
  - run: ./scripts/before.sh
    id: before
  - run: ./scripts/try.sh
    id: try
    foreach: |
      careful
      terse
      idle
      broken
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which version do you keep?
  - run: ./scripts/result.sh
    id: result
`;

const JUDGED = ASKED.replace(
  "  - choose:",
  `  - run: ./scripts/judge.sh
    id: judge
    outputs: { choice: { type: text } }
  - choose:`,
).replace(
  "    ask: Which version do you keep?\n",
  "    ask: Which version do you keep?\n    suggest: ${{ steps.judge.outputs }}\n",
);

const DECIDED = JUDGED.replace(/    ask: .*\n    suggest: /u, "    answer: ");

const TRY = `#!/bin/sh
case "$VERDIKT_VARIANT" in
  careful)
    printf 'short\\n${LONG_LINE}\\nend\\n' > notes.txt
    mkdir -p "$VERDIKT_ARTIFACTS_DIR/api"
    echo "# Careful summary" > "$VERDIKT_ARTIFACTS_DIR/summary.md"
    echo "# Careful plan" > "$VERDIKT_ARTIFACTS_DIR/plan.md"
    echo "# Careful API plan" > "$VERDIKT_ARTIFACTS_DIR/api/plan.md"
    echo "# Long" > "$VERDIKT_ARTIFACTS_DIR/${LONG_NAME}"
    echo "<h1>Bench</h1>" > "$VERDIKT_ARTIFACTS_DIR/bench.html"
    ;;
  terse)
    printf 'short\\nterse\\nend\\n' > notes.txt
    echo "# Terse summary" > "$VERDIKT_ARTIFACTS_DIR/summary.md"
    ;;
  broken) exit 1 ;;
esac
"$VERDIKT_COMMAND" output note=tried
`;

const BEFORE = `#!/bin/sh
folder=$(ls -d "$PWD"/.verdikt/tasks/*/ | head -1)
echo "$folder" > "$HOME/task-folder"
echo "before the variants" > "$folder/log.md"
`;

const JUDGE = `#!/bin/sh
folder=$(cat "$HOME/task-folder")
mkdir -p "$folder/reports"
echo "<h1>Careful wins</h1>" > "$folder/report.html"
echo "<h1>Every detail</h1>" > "$folder/reports/detail.html"
echo "after the judge" >> "$folder/log.md"
"$VERDIKT_COMMAND" output choice='[{"label":"careful","score":0.8,"why":"Says what to do."},{"label":"terse","score":0.4,"why":"Too vague."}]'
`;

const RESULT = `#!/bin/sh
echo "$(sed -n 2p notes.txt | cut -c 1-12)" > "$HOME/result"
`;

type Flow = "asked" | "judged" | "decided";

type Place = { home: ReturnType<typeof prepareTestHome>; root: string };

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function preparePlace(): Place {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  writeFileSync(join(platform.root, "notes.txt"), "short\nstart\nend\n");
  commitAll(platform.root, "add the notes");
  const home = prepareTestHome();
  homes.push(home.home);
  const verdikt = join(home.home, ".verdikt");
  mkdirSync(join(verdikt, "flows"), { recursive: true });
  mkdirSync(join(verdikt, "scripts"), { recursive: true });
  for (const [name, flow] of [
    ["asked", ASKED],
    ["judged", JUDGED],
    ["decided", DECIDED],
  ] as const) {
    writeFileSync(join(verdikt, "flows", `${name}.yaml`), flow);
  }
  for (const [name, body] of [
    ["before.sh", BEFORE],
    ["try.sh", TRY],
    ["judge.sh", JUDGE],
    ["result.sh", RESULT],
  ] as const) {
    writeFileSync(join(verdikt, "scripts", name), body, { mode: 0o755 });
  }
  return { home, root: platform.root };
}

async function launch(
  app: ElectronApplication,
  { root }: Place,
  flow: Flow,
): Promise<Page> {
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1500, height: 960 });
  await openNewTask(app, page);
  await addGitRepository(app, page, root);
  await prompt(page).fill(`/${flow}`);
  await page.keyboard.press("ControlOrMeta+Enter");
  return page;
}

function play(
  flow: Flow,
  walk: (page: Page, place: Place) => Promise<void>,
): Promise<void> {
  const place = preparePlace();
  return withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await walk(await launch(app, place, flow), place);
    },
    { home: place.home },
  );
}

function choiceCard(page: Page): Locator {
  return page.getByRole("group", { name: "Choose a variant" });
}

function box(page: Page, label: string): Locator {
  return choiceCard(page).getByRole("group", { name: `Variant ${label}` });
}

function radio(page: Page, label: string): Locator {
  return choiceCard(page).getByRole("radio", { name: label });
}

function chips(page: Page): Locator {
  return taskPanel(page)
    .getByRole("group", { name: "Variants" })
    .getByRole("button");
}

function shot(page: Page, name: string) {
  return page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

function backgroundOf(element: Locator): Promise<string> {
  return element.evaluate((node) => getComputedStyle(node).backgroundColor);
}

function readHome({ home }: Place, name: string): string {
  const file = join(home.home, name);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
}

function overlapsIn(header: Locator): Promise<string[]> {
  return header.evaluate((element) => {
    const { left, right } = element.getBoundingClientRect();
    const shown = [
      ...element.querySelectorAll("button, [title='Last written']"),
    ]
      .filter((node) => node.checkVisibility())
      .map((node) => ({
        name: node.getAttribute("aria-label") ?? node.textContent,
        box: node.getBoundingClientRect(),
      }));
    return shown.flatMap((one, index) => [
      ...(one.box.left < left || one.box.right > right
        ? [`${one.name} is out`]
        : []),
      ...shown
        .slice(index + 1)
        .filter(
          (other) =>
            one.box.left < other.box.right - 0.5 &&
            other.box.left < one.box.right - 0.5,
        )
        .map((other) => `${one.name} is over ${other.name}`),
    ]);
  });
}

async function resizePanelTo(page: Page, width: number): Promise<void> {
  const handle = page.getByRole("separator", { name: "Resize right panel" });
  const from = await handle.boundingBox();
  const panel = await page.locator("#right-panel").boundingBox();
  if (from === null || panel === null) throw new Error("no panel to resize");
  const x = from.x + from.width / 2;
  const y = from.y + from.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + panel.width - width, y, { steps: 6 });
  await page.mouse.up();
}

test("the whole box of a variant picks it, its buttons open what it wrote without picking it, and a failed variant stays there, set aside", async () => {
  await play("asked", async (page) => {
    await expect(box(page, "careful")).toContainText(/careful.*Script · /u);
    await expect(box(page, "careful")).toContainText("1 file +1 −1");
    await expect(box(page, "idle")).toContainText("Changed nothing");
    await expect(box(page, "broken")).toContainText("failed, set aside");
    await expect(box(page, "broken")).toContainText("Changed nothing");
    await expect(radio(page, "broken")).toBeDisabled();
    await expect(
      choiceCard(page).getByRole("button", { name: "Keep", exact: true }),
    ).toBeDisabled();
    await shot(page, "card");

    const terse = await box(page, "terse").boundingBox();
    if (terse === null) throw new Error("terse has no box");
    const corner = { x: terse.width - 6, y: terse.height - 6 };
    await page.mouse.move(0, 0);
    const resting = await backgroundOf(box(page, "terse"));
    await box(page, "terse").hover({ position: corner });
    await expect.poll(() => backgroundOf(box(page, "terse"))).not.toBe(resting);
    await page.mouse.down();
    await page.mouse.move(terse.x + 20, terse.y + 4, { steps: 4 });
    await page.mouse.up();
    expect(await page.evaluate(() => String(getSelection()))).toBe("");
    await box(page, "terse").click({ position: corner });
    await expect(radio(page, "terse")).toBeChecked();
    await shot(page, "card-picked");

    const refused = await box(page, "broken").boundingBox();
    if (refused === null) throw new Error("broken has no box");
    await page.mouse.click(refused.x + 200, refused.y + 12);
    await expect(radio(page, "terse")).toBeChecked();

    await box(page, "careful")
      .getByRole("button", { name: /^Changes of careful/u })
      .click();
    await expect(tab(page, "Changes")).toHaveAttribute("aria-selected", "true");
    await box(page, "careful")
      .getByRole("button", { name: "api/plan.md of careful" })
      .click();
    await expect(reader(page, "plan.md")).toContainText("Careful API plan");
    await box(page, "careful").getByRole("button", { name: /more/u }).click();
    await page.getByRole("menuitem", { name: "summary.md" }).click();
    await expect(reader(page, "summary.md")).toContainText("Careful summary");
    await expect(radio(page, "terse")).toBeChecked();

    await radio(page, "terse").focus();
    await page.keyboard.press("ArrowDown", { delay: 60 });
    await expect(radio(page, "idle")).toBeChecked();
    await page.keyboard.press("ArrowDown", { delay: 60 });
    await expect(radio(page, "careful")).toBeChecked();
    await page.keyboard.press("Tab");
    await expect(
      box(page, "careful").getByRole("button", { name: /^Changes of/u }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tab(page, "Changes")).toHaveAttribute("aria-selected", "true");
    await expect(radio(page, "careful")).toBeChecked();
  });
});

test("one Changes tab goes from a variant to the other, never to one that wrote nothing, and closes with their documents once one is kept", async () => {
  await play("asked", async (page, place) => {
    await box(page, "careful")
      .getByRole("button", { name: /^Changes of careful/u })
      .click();
    await expect(chips(page)).toHaveText(["careful", "terse"]);
    await box(page, "terse")
      .getByRole("button", { name: /^Changes of terse/u })
      .click();
    await expect(openFiles(page).getByRole("tab")).toHaveText(["Changes"]);
    await expect(chips(page).nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(taskPanel(page)).toContainText("of terse, open as documents");
    await shot(page, "single-changes-tab");

    await box(page, "terse")
      .getByRole("button", { name: "summary.md of terse" })
      .click();
    await expect(reader(page, "summary.md")).toContainText("Terse summary");
    await expect(
      taskPanel(page).getByRole("button", { name: /compare/iu }),
    ).toHaveCount(0);
    await taskPanel(page).getByRole("combobox", { name: "Version" }).click();
    await expect(page.getByRole("option")).toHaveText([
      /^Run 1 · careful/u,
      /^Run 1 · terse/u,
    ]);
    await shot(page, "variants-menu");
    await page.getByRole("option", { name: /careful/u }).click();
    await expect(reader(page, "summary.md")).toContainText("Careful summary");
    await box(page, "careful")
      .getByRole("button", { name: "bench.html of careful" })
      .click();
    await expect(openFiles(page).getByRole("tab")).toHaveText([
      "Changes",
      "summary.md",
      "bench.html",
    ]);
    await expect(
      taskPanel(page).getByRole("combobox", { name: "Version" }),
    ).toHaveCount(0);

    await radio(page, "terse").check();
    await choiceCard(page).getByRole("button", { name: "Keep terse" }).click();
    await expect(choiceCard(page)).toBeHidden();
    await expect(openFiles(page)).toHaveCount(0);
    await expect.poll(() => readHome(place, "result")).toBe("terse");

    const tree = page.getByRole("tree", { name: "Tasks" });
    await tree.getByRole("treeitem", { name: /^try · 4 variants/u }).click();
    await tree
      .getByRole("treeitem", { name: /^careful, /u })
      .getByRole("link")
      .click();
    await expect(
      page.getByRole("heading", { name: "careful · not kept" }),
    ).toBeVisible();
    await expect(
      page.getByText("The worktree holds terse’s version."),
    ).toBeVisible();
    await shot(page, "script-variant-set-aside");
    await page.getByRole("button", { name: /^Changes of careful/u }).click();
    await expect(chips(page)).toHaveText(["careful", "terse"]);
  });
});

test("the documents a judge wrote open from the card and stay in the task after Keep, in a folder too", async () => {
  await play("judged", async (page, place) => {
    await expect(radio(page, "careful")).toBeChecked();
    await expect(box(page, "careful")).toContainText("#1 careful");
    await expect(box(page, "careful")).toContainText("suggested");
    await expect(box(page, "careful")).toContainText("0.80");
    const report = choiceCard(page).getByRole("button", {
      name: "report.html",
      exact: true,
    });
    await expect(report).toBeVisible();
    await shot(page, "card-with-report");

    await choiceCard(page)
      .getByRole("button", { name: "reports/detail.html", exact: true })
      .click();
    await expect(htmlFrame(page, "detail.html").locator("h1")).toHaveText(
      "Every detail",
    );
    await report.click();
    await expect(htmlFrame(page, "report.html").locator("h1")).toHaveText(
      "Careful wins",
    );
    await shot(page, "report-open");

    await choiceCard(page)
      .getByRole("button", { name: "Keep careful" })
      .click();
    await expect(choiceCard(page)).toBeHidden();
    await expect.poll(() => readHome(place, "result")).not.toBe("");
    await expect(htmlFrame(page, "report.html").locator("h1")).toHaveText(
      "Careful wins",
    );
    await expect(openFiles(page).getByRole("tab")).toHaveText([
      "detail.html",
      "report.html",
    ]);
    const folder = readHome(place, "task-folder");
    expect(readFileSync(join(folder, "reports", "detail.html"), "utf8")).toBe(
      "<h1>Every detail</h1>\n",
    );
    expect(readFileSync(join(folder, "log.md"), "utf8")).toBe(
      "before the variants\nafter the judge\n",
    );
    for (const name of ["detail.html", "report.html"]) {
      await taskPanel(page)
        .getByRole("button", { name: `Close ${name}`, includeHidden: true })
        .click();
    }
    await expect(taskDocumentRow(page, "report.html")).toBeVisible();
    await expect(taskDocumentRow(page, "log.md")).toBeVisible();
    await shot(page, "report-kept");
  });
});

test("a judge still chooses alone, with no card, and its report stays", async () => {
  await play("decided", async (page, place) => {
    await expect
      .poll(() => readHome(place, "result"), { timeout: 45_000 })
      .toBe("const wide =");
    await expect(choiceCard(page)).toHaveCount(0);
    const folder = readHome(place, "task-folder");
    expect(existsSync(join(folder, "report.html"))).toBe(true);
    expect(existsSync(join(folder, "reports", "detail.html"))).toBe(true);
  });
});

test("a changed line is coloured to its end once scrolled right, in one column and in two", async () => {
  await play("asked", async (page) => {
    await box(page, "careful")
      .getByRole("button", { name: /^Changes of careful/u })
      .click();
    for (const { layout, name } of [
      { layout: "Unified", name: "Changes to notes.txt" },
      { layout: "Split", name: "Changes to notes.txt after" },
    ]) {
      await taskPanel(page).getByRole("button", { name: layout }).click();
      const diff = taskPanel(page).getByRole("region", { name, exact: true });
      await expect(diff).toContainText("const wide");
      const ends = await diff.evaluate((region) => {
        region.scrollLeft = region.scrollWidth;
        const { right } = region.getBoundingClientRect();
        return {
          scrolled: region.scrollLeft,
          short: [...region.querySelectorAll("[data-change]")]
            .filter((line) => line.getBoundingClientRect().right < right - 1)
            .map((line) => line.textContent),
          cut: [...region.querySelectorAll("[data-change]")]
            .filter((line) => line.scrollWidth > line.clientWidth)
            .map((line) => line.textContent),
        };
      });
      expect(ends.scrolled).toBeGreaterThan(500);
      expect(ends.short).toEqual([]);
      expect(ends.cut).toEqual([]);
      await shot(page, `diff-scrolled-${layout.toLowerCase()}`);
    }
  });
});

test("the header of a variant's document gives up its age, then its path, and nothing overlaps at any width", async () => {
  await play("asked", async (page) => {
    await box(page, "terse")
      .getByRole("button", { name: "summary.md of terse" })
      .click();
    const header = taskPanel(page).locator("[data-slot=reader-header]");
    const age = header.getByTitle("Last written");
    const path = header.getByRole("button", { name: /^Copy path/u });
    await expect(
      header.getByRole("combobox", { name: "Version" }),
    ).toBeVisible();
    const shown: string[] = [];
    for (const width of [780, 700, 660, 620, 580, 540, 500, 460, 420, 380]) {
      await resizePanelTo(page, width);
      await expect
        .poll(async () => (await header.boundingBox())?.width ?? 0)
        .toBeLessThan(width + 4);
      expect(await overlapsIn(header), `at ${String(width)}`).toEqual([]);
      const parts = [
        (await age.isVisible()) ? "age" : "",
        (await path.isVisible()) ? "path" : "",
      ];
      shown.push(parts.filter((part) => part !== "").join(" and "));
    }
    expect([...new Set(shown)]).toEqual(["age and path", "path", ""]);
    await shot(page, "narrow-panel");
  });
});
