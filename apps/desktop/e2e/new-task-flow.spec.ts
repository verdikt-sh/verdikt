import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { createGitRepo } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  continueWithoutFlow,
  fakeClaude,
  heading,
  openNewTask,
  outsideAnyRepo,
  pressNewTask,
  prompt,
  removeScratch,
  scanBothThemes,
} from "./new-task-screen.js";

test.afterEach(removeScratch);

const SHIP = [
  "description: Research, then build.",
  "inputs:",
  "  issue: { type: text, required: true, label: Issue }",
  "steps:",
  "  - skill: research",
  '    args: "${{ inputs.issue }}"',
  "    then: goes-on",
  "  - skill: implement",
].join("\n");

function repoWithShipFlow(): string {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  for (const skill of ["research", "implement"]) {
    mkdirSync(join(repo, ".claude", "skills", skill), { recursive: true });
    writeFileSync(
      join(repo, ".claude", "skills", skill, "SKILL.md"),
      `Do the ${skill}.\n`,
    );
  }
  mkdirSync(join(repo, ".verdikt", "flows"), { recursive: true });
  writeFileSync(join(repo, ".verdikt", "flows", "ship-feature.yaml"), SHIP);
  return repo;
}

test("New task asks for a flow first in a repository that has some, then asks only for the inputs the flow declares", async () => {
  const repo = repoWithShipFlow();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, repo);
      await expect(prompt(page)).toBeVisible();

      await pressNewTask(app);
      await expect(heading(page)).toBeVisible();
      const choices = page.getByRole("listbox");
      await expect(
        choices.getByRole("option", { name: /^\/ship-feature/u }),
      ).toBeVisible();
      await scanBothThemes(page);

      await continueWithoutFlow(page).click();
      await expect(prompt(page)).toBeVisible();
      await page.getByRole("link", { name: "Change" }).click();

      await expect(page.getByRole("combobox")).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(
        page.getByRole("link", { name: /^Continue with \/ship-feature/u }),
      ).toBeVisible();
      await page.keyboard.press("Enter");
      const form = page.getByRole("form", { name: "Inputs of /ship-feature" });
      await expect(form).toBeVisible();
      await expect(prompt(page)).toHaveCount(0);
      await scanBothThemes(page);

      await expect(
        form.getByRole("button", { name: /^Launch/u }),
      ).toBeDisabled();
      await page.keyboard.press("ControlOrMeta+Enter");
      await expect(form).toContainText("/ship-feature needs its Issue.");

      await form.getByLabel(/^Issue/u).fill("NW-482");
      await form.getByRole("button", { name: /^Launch/u }).click();
      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}\/sessions\//u);
    },
    { env: fakeClaude() },
  );
});
