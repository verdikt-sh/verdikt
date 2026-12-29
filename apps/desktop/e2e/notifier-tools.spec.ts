import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";
import { homeOf, repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";

const PHONE = "phone/notify";
const PHONE_SCRIPT = `#!/bin/sh
# Send Verdikt's notifications to my phone, and bring my answer back.
#
# notifier: true
# inputs:
#   title: { type: text, required: true }
#   text: { type: text }
#   choices: { type: text, many: true }
#   can_reply: { type: switch }
# outputs: [choice, reply]
waits=""
for word in "$@"; do
  printf "%s\\n" "$word" >> "$HOME/phone.txt"
  case "$word" in --choices|--can_reply) waits=yes ;; esac
done
if [ -z "$waits" ]; then echo "{}"; exit 0; fi
while [ ! -f "$HOME/answer.json" ]; do sleep 0.1; done
cat "$HOME/answer.json"
`;

const FLOW = `description: Ship after a yes
version: 2
steps:
  - run: ./scripts/ok.sh
    id: push
    confirm: true
  - run: ./scripts/ok.sh
    id: announce
`;

const OK = '#!/bin/sh\necho "went well"\n';
const NARROW = { width: 640, height: 720 };

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode: 0o755 });
}

function answerFrom(home: string, choice: string): void {
  const draft = join(home, "answer.draft");
  put(draft, JSON.stringify({ choice }));
  renameSync(draft, join(home, "answer.json"));
}

function receivedIn(home: string): string {
  const path = join(home, "phone.txt");
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

async function openNotifications(page: Page): Promise<Locator> {
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page
    .getByRole("navigation", { name: "Settings" })
    .getByRole("link", { name: "Notifications" })
    .click();
  return page.getByRole("region", { name: "Settings" });
}

async function addPhone(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Add a tool" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Adding it trusts its script");
  await expectNoAccessibilityViolations(page, { electron: true });
  await dialog.getByRole("button", { name: `Add ${PHONE}` }).click();
  await expect(dialog).toBeHidden();
}

test("the notifications go to a tool of the user, whose answer approves the step that waits", async () => {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const home = await homeOf(app);
    put(join(home, ".verdikt/tools/phone/notify.sh"), PHONE_SCRIPT);
    put(join(home, ".verdikt/flows/ship.yaml"), FLOW);
    put(join(home, ".verdikt/scripts/ok.sh"), OK);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);

    const settings = await openNotifications(page);
    await expect(settings.getByRole("checkbox")).toHaveCount(0);
    await addPhone(page);

    const finished = settings.getByRole("checkbox", {
      name: `A flow finished ${PHONE}`,
    });
    await expect(finished).toBeChecked();
    await finished.click();
    await expect(finished).not.toBeChecked();
    await expectNoAccessibilityViolations(page, { electron: true });
    await page.setViewportSize(NARROW);
    await expect(finished).toBeVisible();

    await settings.getByRole("link", { name: `Open ${PHONE}` }).click();
    await page.getByRole("radio", { name: "Always" }).click();
    await page.getByRole("button", { name: /^Send a test/u }).click();
    await expect(page.getByRole("list", { name: "Last sent" })).toContainText(
      "Waiting for your answer",
    );
    answerFrom(home, "approve");
    await expect(page.getByRole("list", { name: "Last sent" })).toContainText(
      "It brought “approve” at",
    );
    await expectNoAccessibilityViolations(page, { electron: true });
    rmSync(join(home, "answer.json"));
    rmSync(join(home, "phone.txt"));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press("Escape");
    await openNewTask(app, page);
    await prompt(page).fill("/ship the sync");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(
      page.getByRole("group", { name: "Approve the step" }),
    ).toBeVisible();
    await expect.poll(() => receivedIn(home)).toContain("approve\n");
    answerFrom(home, "approve");

    await expect(
      page.getByRole("group", { name: "Approve the step" }),
    ).toBeHidden();
    await page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { level: 3, name: /^push/u })
      .getByRole("link")
      .click();
    await expect(page.getByText(`by you through ${PHONE}`)).toBeVisible();
  });
});
