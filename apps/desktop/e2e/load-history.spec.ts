import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { expect, test } from "@playwright/test";
import { hardKill } from "@repo/host/test/process-probe";

import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitTask,
} from "./new-task-screen.js";
import {
  homeOf,
  repoWithLaunch,
  type ScriptRepo,
  taskShell,
} from "./script-tasks.js";
import { SEED_DATABASE } from "./seed-tasks.js";

const LEAVES_A_SLEEP = [
  "#!/bin/sh",
  "sleep 600 &",
  "echo $! > .verdikt/sleep.pid",
  "echo started",
  "",
].join("\n");

const FAST_LOAD = JSON.stringify({ sampleMs: 500, flushMs: 2000 });

type MinuteRow = {
  subject: string;
  subject_id: string;
  part: string;
  samples: number;
  memory_peak: number;
};

type Annotation = { task_id: string | null; kind: string; value: string };

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function readAll<Row>(userData: string, query: string): Row[] {
  const database = new DatabaseSync(join(userData, SEED_DATABASE), {
    readOnly: true,
  });
  try {
    return database
      .prepare(query)
      .all()
      .map((row) => Object(row));
  } finally {
    database.close();
  }
}

function minuteRows(userData: string): MinuteRow[] {
  return readAll<MinuteRow>(
    userData,
    "select subject, subject_id, part, samples, memory_peak from load_minute",
  );
}

function taskIds(userData: string): string[] {
  return readAll<{ id: string }>(userData, "select id from task").map(
    (row) => row.id,
  );
}

function annotations(userData: string): Annotation[] {
  return readAll<Annotation>(
    userData,
    "select task_id, kind, value from load_annotation",
  );
}

test("with a task running its launch, the launch's processes and Verdikt itself land as minute rows in the local database, next to what changed", async () => {
  const platform = repoWithLaunch(LEAVES_A_SLEEP);
  scratch.push(platform);
  const userData = test.info().outputPath("user-data");
  const noDocker = test.info().outputPath("no-docker.sock");
  let sleeper: number | null = null;
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        const home = await homeOf(app);
        await openNewTask(app, page);
        await addGitRepository(app, page, platform.root);
        await submitTask(page, "Fix the login");
        await page.getByRole("button", { name: /Trust and run/u }).click();
        await expect(taskShell(page)).toBeVisible();
        sleeper = Number(
          readFileSync(
            join(
              home,
              "Verdikt",
              "worktrees",
              "platform",
              "fix-the-login",
              ".verdikt",
              "sleep.pid",
            ),
            "utf8",
          ),
        );
        const [taskId] = taskIds(userData);

        await expect
          .poll(() =>
            minuteRows(userData)
              .filter((row) => row.samples >= 1 && row.memory_peak > 0)
              .map((row) =>
                row.subject === "task"
                  ? `${row.subject} ${row.part} ${row.subject_id === taskId ? "of the task" : "elsewhere"}`
                  : `${row.subject} ${row.part}`,
              ),
          )
          .toEqual(
            expect.arrayContaining([
              "app all",
              "repo all",
              "task script of the task",
            ]),
          );
        expect(
          annotations(userData).map(({ task_id, kind, value }) => {
            const [first = "", second = ""] = value.split(" ");
            const of = task_id === taskId ? " of the task" : "";
            return kind === "version" || kind === "machine"
              ? kind
              : kind === "commit"
                ? `commit on ${second}${of}`
                : `${kind} ${first}${of}`;
          }),
        ).toEqual(
          expect.arrayContaining([
            "version",
            "machine",
            "script launch of the task",
            "commit on verdikt/fix-the-login of the task",
            "docker unreachable",
          ]),
        );

        await app.close();
      },
      {
        env: {
          VERDIKT_TEST_LOAD: FAST_LOAD,
          DOCKER_HOST: `unix://${noDocker}`,
        },
      },
    );
  } finally {
    if (sleeper !== null) hardKill([sleeper]);
  }
});
