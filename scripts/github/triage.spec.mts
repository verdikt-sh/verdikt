import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInThisContext } from "node:vm";

import { parse } from "yaml";

type Issue = { body: string; labels: string[]; type: string | null };

type Played = { added: string[]; types: string[] };

const REPOSITORY = { owner: "verdikt-sh", repo: "verdikt" };

const MARKED = "### What happened\n\nEmpty.\n\n<!-- verdikt:from-app -->\n";

const WRITTEN = "### What happened\n\nEmpty.\n";

const WORKFLOW = new URL("../../.github/workflows/triage.yml", import.meta.url);

function propose(): (...scope: unknown[]) => Promise<void> {
  const workflow: {
    jobs: { propose: { steps: { with: { script: string } }[] } };
  } = parse(readFileSync(WORKFLOW, "utf8"));
  return runInThisContext(
    `(async (github, context, core) => {\n${workflow.jobs.propose.steps[0]?.with.script ?? ""}\n})`,
  );
}

async function play({ body, labels, type }: Issue): Promise<Played> {
  const played: Played = { added: [], types: [] };
  await propose()(
    {
      rest: {
        issues: {
          get: async () => ({
            data: {
              body,
              labels: labels.map((name) => ({ name })),
              type: type === null ? null : { name: type },
            },
          }),
          addLabels: async (added: { labels: string[] }) => {
            played.added.push(...added.labels);
          },
          update: async (updated: { type: string }) => {
            played.types.push(updated.type);
            return { data: { type: { name: updated.type } } };
          },
        },
      },
    },
    { repo: REPOSITORY, payload: { issue: { number: 288 } } },
    { setFailed: (message: string) => assert.fail(message) },
  );
  return played;
}

test("an issue sent from the app is labelled so, and proposed its type", async () => {
  assert.deepEqual(await play({ body: MARKED, labels: [], type: null }), {
    added: ["needs-bot", "from-app"],
    types: ["Bug"],
  });
});

test("an issue written by hand is not labelled as sent from the app", async () => {
  assert.deepEqual(await play({ body: WRITTEN, labels: [], type: null }), {
    added: ["needs-bot"],
    types: ["Bug"],
  });
});

test("an issue that has its labels is given none again", async () => {
  assert.deepEqual(
    await play({
      body: MARKED,
      labels: ["needs-bot", "from-app"],
      type: null,
    }),
    { added: [], types: ["Bug"] },
  );
});

test("an issue sent from the app that has its type still gets its label", async () => {
  assert.deepEqual(
    await play({ body: MARKED, labels: ["needs-bot"], type: "Bug" }),
    { added: ["from-app"], types: [] },
  );
});
