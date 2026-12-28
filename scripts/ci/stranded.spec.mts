import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { playStep, readRepoFile } from "../github/play-step.mts";
import {
  type Decision,
  decide,
  type EndedRun,
  type Job,
  MACOS_CLOSINGS,
} from "./stranded.mts";

type RecordedRun = {
  attempt: number;
  passed: string[];
  skipped: string[];
  stopped: { name: string; conclusion: string; annotations: string[] }[];
};

const RECORDED: Record<string, RecordedRun> = JSON.parse(
  readRepoFile("scripts/ci/fixtures/main-runs.json"),
);
const GATE_ID = 900;
const SHA = "3e58e31f";
const NEWER = { id: 2, sha: "545e5398" };
const NO_RUNNER =
  "The job was not acquired by Runner of type hosted even after multiple attempts";

function job(
  name: string,
  conclusion: string,
  annotations: string[] = [],
): Job {
  return { id: 1, name, conclusion, annotations };
}

function run(change: Partial<EndedRun> = {}): EndedRun {
  return {
    id: 1,
    workflow: "CI",
    event: "push",
    branch: "main",
    sha: SHA,
    attempt: 1,
    newest: { id: 1, sha: SHA },
    jobs: [],
    ...change,
  };
}

function gateOf(workflow: string): Job {
  const gate = MACOS_CLOSINGS[workflow]?.gate ?? "";
  return { ...job(gate, "success"), id: GATE_ID };
}

function recorded(id: string): Job[] {
  const found = RECORDED[id];
  assert.ok(found, id);
  return [
    gateOf("CI"),
    ...found.passed.map((name) => job(name, "success")),
    ...found.skipped.map((name) => job(name, "skipped")),
    ...found.stopped.map(({ name, conclusion, annotations }) =>
      job(name, conclusion, annotations),
    ),
  ];
}

const STRANDED = recorded("52022596951");

function actionOf(change: Partial<EndedRun>): Decision["action"] {
  return decide(run({ jobs: STRANDED, ...change })).action;
}

for (const id of ["52022596951", "51982646140"]) {
  test(`run ${id}, whose macOS job got no runner, is retried twice, then closed`, () => {
    const jobs = recorded(id);

    assert.equal(decide(run({ jobs, attempt: 1 })).action, "rerun");
    assert.equal(decide(run({ jobs, attempt: 2 })).action, "rerun");
    assert.deepEqual(decide(run({ jobs, attempt: 3 })), {
      action: "close",
      gate: GATE_ID,
      job: "end-to-end macOS",
      why: "no runner took end-to-end macOS in 3 attempts",
    });
  });
}

for (const [id, broken, beside] of [
  ["52171951208", "lint and typecheck", "end-to-end macOS"],
  ["51983697554", "end-to-end core (2/3)", "end-to-end macOS"],
  ["52027739151", "end-to-end macOS", "performance"],
] as const) {
  test(`run ${id} stays red for ${broken}, and says ${beside} got no runner`, () => {
    for (const attempt of [1, 3]) {
      assert.deepEqual(decide(run({ jobs: recorded(id), attempt })), {
        action: "leave",
        why: `failed on its own: ${broken}; no runner took ${beside}, which says nothing of the code`,
      });
    }
  });
}

test("run 51980583860, whose macOS job failed in its tests, stays red", () => {
  assert.deepEqual(decide(run({ jobs: recorded("51980583860"), attempt: 3 })), {
    action: "leave",
    why: "failed on its own: end-to-end macOS",
  });
});

for (const id of ["52094068653", "52028669704"]) {
  test(`the performance job of run ${id}, in its own workflow, is retried, then closed`, () => {
    const jobs = [
      gateOf("Performance"),
      ...recorded(id).filter(({ name }) => name === "performance"),
    ];
    const night = { workflow: "Performance", event: "schedule", jobs };

    assert.equal(decide(run({ ...night, attempt: 1 })).action, "rerun");
    assert.deepEqual(decide(run({ ...night, attempt: 3 })), {
      action: "close",
      gate: GATE_ID,
      job: "performance",
      why: "no runner took performance in 3 attempts",
    });
  });
}

test("a run of main that a newer commit replaced is closed at once", () => {
  assert.deepEqual(decide(run({ jobs: STRANDED, newest: NEWER })), {
    action: "close",
    gate: GATE_ID,
    job: "end-to-end macOS",
    why: "no runner took end-to-end macOS; a newer commit took over",
  });
});

test("a run is left alone when a newer one checks the same commit, since a rerun would cancel it", () => {
  assert.equal(actionOf({ newest: { id: 2, sha: SHA }, attempt: 3 }), "leave");
});

test("only main is ever closed: elsewhere a job no runner took stays a failure", () => {
  for (const elsewhere of [
    { event: "pull_request", branch: "feat/themes" },
    { event: "pull_request", branch: "main" },
    { event: "workflow_dispatch", branch: "release-please--branches--main" },
  ]) {
    assert.equal(actionOf({ ...elsewhere, attempt: 1 }), "rerun");
    assert.equal(actionOf({ ...elsewhere, attempt: 3 }), "leave");
    assert.equal(actionOf({ ...elsewhere, newest: NEWER }), "leave");
  }
});

test("a release or its verification is never closed", () => {
  for (const workflow of ["Release", "Verify the release"]) {
    assert.equal(actionOf({ workflow, attempt: 1 }), "rerun");
    assert.equal(actionOf({ workflow, attempt: 3 }), "leave");
  }
});

test("a verdict inside a called workflow does not count as a failure of its own", () => {
  const jobs = [
    job("suites / end-to-end macOS", "cancelled", [NO_RUNNER]),
    job("suites / ci-ok", "failure"),
    job("release-ok", "failure"),
  ];

  assert.equal(actionOf({ workflow: "Verify the release", jobs }), "rerun");
});

test("a run is closed only when the macOS job alone got no runner", () => {
  const jobs = [...STRANDED, job("unit tests (1/3)", "cancelled", [NO_RUNNER])];

  assert.equal(actionOf({ jobs, attempt: 3 }), "leave");
});

test("a gate that got no runner is not rerun, since that would close a run whose macOS job was never tried", () => {
  const gate = job("macOS gate", "cancelled", [NO_RUNNER]);

  assert.equal(actionOf({ jobs: [gate, job("ci-ok", "failure")] }), "leave");
});

test("a run without a gate, from before there was one, stays as it is", () => {
  const jobs = STRANDED.filter(({ id }) => id !== GATE_ID);

  assert.equal(actionOf({ jobs, attempt: 3 }), "leave");
});

test("a job cancelled for another reason is not taken for a missing runner", () => {
  const jobs = [
    gateOf("CI"),
    job("end-to-end macOS", "cancelled", ["The operation was canceled."]),
  ];

  assert.equal(actionOf({ jobs }), "leave");
});

test("only a CI of main whose ci-ok passed counts as verified", () => {
  const passed = [job("end-to-end macOS", "success"), job("ci-ok", "success")];
  const closed = [job("end-to-end macOS", "skipped"), job("ci-ok", "skipped")];

  assert.equal(actionOf({ jobs: passed }), "verified");
  assert.equal(actionOf({ jobs: closed }), "leave");
  assert.equal(actionOf({ jobs: passed, event: "pull_request" }), "leave");
});

const SCRIPT = fileURLToPath(new URL("stranded.mts", import.meta.url));

function played({ attempt, macos }: { attempt: number; macos: string }) {
  const stopped = macos === "cancelled";
  const jobs = [
    { id: GATE_ID, name: "macOS gate", conclusion: "success" },
    { id: 7, name: "end-to-end macOS", conclusion: macos },
    { id: 8, name: "ci-ok", conclusion: stopped ? "failure" : "success" },
  ];
  const workflowRun = {
    id: 1,
    name: "CI",
    event: "push",
    head_branch: "main",
    head_sha: SHA,
    run_attempt: attempt,
    workflow_id: 5,
  };
  const answers = [
    ["*check-runs/7/annotations", [{ message: NO_RUNNER }]],
    ["*check-runs/8/annotations", []],
    ["*attempts/*/jobs*", { jobs }],
    ["*workflows/5/runs*", { workflow_runs: [workflowRun] }],
    [
      "*commits/*/status*",
      { statuses: [{ context: "macOS checks", state: "pending" }] },
    ],
  ] as const;
  const cases = answers.map(
    ([pattern, answer]) => `${pattern}) echo '${JSON.stringify(answer)}' ;;`,
  );
  const { status, calls } = playStep({
    script: `echo '${JSON.stringify({ workflow_run: workflowRun })}' > event.json\nnode "${SCRIPT}"`,
    gh: ['case "$*" in', ...cases, "esac"].join("\n"),
    env: { GITHUB_EVENT_PATH: "event.json" },
  });
  assert.equal(status, 0);
  return calls.filter((call) => /POST|^run /u.test(call));
}

test("the first attempts rerun the failed jobs, and the last one marks the commit, then runs the gate again", () => {
  assert.deepEqual(played({ attempt: 1, macos: "cancelled" }), [
    "run rerun 1 --failed --repo acme/app",
  ]);

  const [mark, gate, ...others] = played({ attempt: 3, macos: "cancelled" });

  assert.deepEqual(others, []);
  assert.equal(
    gate,
    `api --method POST repos/acme/app/actions/jobs/${GATE_ID}/rerun`,
  );
  assert.match(
    mark ?? "",
    /statuses\/3e58e31f .*state=pending .*Not verified: no macOS machine took "end-to-end macOS"/u,
  );
});

test("a commit marked as not verified is marked as verified once ci-ok passes", () => {
  const [mark, ...others] = played({ attempt: 5, macos: "success" });

  assert.deepEqual(others, []);
  assert.match(mark ?? "", /statuses\/3e58e31f .*state=success/u);
});
