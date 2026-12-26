import {
  isWorktreeFailure,
  WorktreeAggregate,
  type WorktreeFailure,
  type WorktreeKind,
  type WorktreeStatus,
} from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { ranked } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Action {
  failure: WorktreeFailure | null;
  at: number;
}

interface History {
  kind: WorktreeKind;
  at: number;
  actions: Action[];
}

const PLACE = {
  taskId: "task-1",
  repoId: "repo-1",
  path: "/worktrees/platform/fix",
  branch: "ada/fix",
};
const FAILURES: WorktreeFailure[] = [
  "repo-missing",
  "base-missing",
  "branch-unavailable",
  "path-taken",
  "timed-out",
  "git-missing",
  "git-too-old",
  "interrupted",
  "unknown",
];
const LATEST = 2_000_000;
const STARTED: Record<WorktreeKind, string> = {
  worktree: "started",
  checkout: "checked out",
};
const MAX_ACTIONS = 4;

const LAWS: Law[] = [
  {
    id: "starts-creating",
    statement:
      "a worktree starts while it is made, known by its task, with its repo, path and branch and no failure",
    authority:
      'worktree GLOSSARY "Worktree state": "creating, ready or failed"; worktree.aggregate.spec "starts while it is being made, known by its task"',
  },
  {
    id: "a-checkout-owns-no-folder",
    statement:
      "a checkout worktree is ready at once in the repo's own folder and never owns it, while a worktree of its own owns its folder once it is ready",
    authority:
      'ADR-0218: "Verdikt makes no worktree for it, runs no launch or teardown script in it, writes no task folder, documents or locked copies in it, and never removes the folder"; worktree GLOSSARY: "a checkout worktree [...] is the repo\'s own folder instead, ready at once"',
  },
  {
    id: "ends-once",
    statement:
      "the first end of its making, ready or failed with its reason, is dated and stays, whatever comes after",
    authority:
      'worktree GLOSSARY "Worktree failure": "kept with the worktree; a worktree is never made again on its own"; worktree.aggregate.spec "becomes ready once" and "fails with its code, and stays failed"',
  },
  {
    id: "knows-its-failures",
    statement:
      "every reason of the closed set reads as a failure, and no other text",
    authority:
      'worktree GLOSSARY "Worktree failure": "one of a closed set of reasons"; worktree.repository.spec "reads a failure it does not know as unknown"',
  },
];

interface Model {
  kind: WorktreeKind;
  status: WorktreeStatus;
  failure: WorktreeFailure | null;
  updatedAt: number;
}

function recordOf({ kind, status, failure, updatedAt }: Model): object {
  return {
    ...PLACE,
    kind,
    status,
    failure,
    isCreating: status === "creating",
    isReady: status === "ready",
    ownsFolder: status === "ready" && kind === "worktree",
    updatedAt,
  };
}

function simulate({ kind, at, actions }: History): {
  observations: Observation[];
  states: string[];
  model: Model;
} {
  const model: Model = {
    kind,
    status: kind === "checkout" ? "ready" : "creating",
    failure: null,
    updatedAt: at,
  };
  const states: string[] = [];
  const observations: Observation[] = [
    { checkpoint: STARTED[kind], value: recordOf(model) },
  ];
  for (const { failure, at: endedAt } of actions) {
    states.push(
      kind === "checkout"
        ? `${failure === null ? "ready" : "failed"} on a checkout`
        : `${failure === null ? "ready" : "failed"} while ${model.status}`,
    );
    if (model.status === "creating") {
      model.status = failure === null ? "ready" : "failed";
      model.failure = failure;
      model.updatedAt = endedAt;
    }
    observations.push({ checkpoint: "ended", value: recordOf(model) });
    if (failure !== null) {
      observations.push({ checkpoint: "known", value: [true, false] });
    }
  }
  return { observations, states, model };
}

type Start = (kind: WorktreeKind, at: Date) => WorktreeAggregate;

function recordOfWorktree(worktree: WorktreeAggregate): object {
  return {
    taskId: worktree.taskId,
    repoId: worktree.repoId,
    path: worktree.path,
    branch: worktree.branch,
    kind: worktree.kind,
    status: worktree.status,
    failure: worktree.failure,
    isCreating: worktree.isCreating(),
    isReady: worktree.isReady(),
    ownsFolder: worktree.ownsFolder(),
    updatedAt: worktree.updatedAt.getTime(),
  };
}

function driverWith(start: Start): Driver<History> {
  return ({ kind, at, actions }, observe) => {
    const worktree = start(kind, new Date(at));
    observe(STARTED[kind], recordOfWorktree(worktree));
    for (const { failure, at: endedAt } of actions) {
      if (failure === null) worktree.ready(new Date(endedAt));
      else worktree.fail(failure, new Date(endedAt));
      observe("ended", recordOfWorktree(worktree));
      if (failure !== null)
        observe("known", [
          isWorktreeFailure(failure),
          isWorktreeFailure(`${failure}!`),
        ]);
    }
  };
}

function startOf(kind: WorktreeKind, at: Date): WorktreeAggregate {
  return kind === "checkout"
    ? WorktreeAggregate.onCheckout({ ...PLACE, at })
    : WorktreeAggregate.start({ ...PLACE, at });
}

class FailsOnceReady extends WorktreeAggregate {
  public override fail(failure: WorktreeFailure, at: Date): void {
    if (this.isReady()) this.props.status = "creating";
    super.fail(failure, at);
  }
}

const ORACLE: Oracle<History> = {
  name: "worktree",
  owns: [
    "packages/core/src/modules/worktree/domain/worktree/worktree.aggregate.ts",
  ],
  laws: LAWS,
  limits:
    "A worktree made again is a new start over the same row, which the repository holds.",
  checkpoints: {
    started: "starts-creating",
    "checked out": "a-checkout-owns-no-folder",
    ended: "ends-once",
    known: "knows-its-failures",
  },
  histories: fc.record({
    kind: fc.constantFrom<WorktreeKind>("worktree", "checkout"),
    at: fc.nat(LATEST),
    actions: fc.array(
      fc.record({
        failure: fc.option(fc.constantFrom(...FAILURES)),
        at: fc.nat(LATEST),
      }),
      { maxLength: MAX_ACTIONS },
    ),
  }),
  constructed: {
    "a late failure after a worktree is ready": {
      kind: "worktree",
      at: 1,
      actions: [
        { failure: null, at: 2 },
        { failure: "timed-out", at: 3 },
        { failure: null, at: 4 },
      ],
    },
    "a host that stopped, then a late end": {
      kind: "worktree",
      at: 1,
      actions: [
        { failure: "interrupted", at: 2 },
        { failure: null, at: 3 },
        { failure: "unknown", at: 4 },
      ],
    },
    "a checkout, then a late failure": {
      kind: "checkout",
      at: 1,
      actions: [
        { failure: "interrupted", at: 2 },
        { failure: null, at: 3 },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(startOf),
  reach: {
    states: [
      ...["creating", "ready", "failed"].flatMap((status) => [
        `ready while ${status}`,
        `failed while ${status}`,
      ]),
      "ready on a checkout",
      "failed on a checkout",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a ready worktree that a late failure fails",
      laws: ["ends-once"],
      driver: driverWith(
        (kind, at) =>
          new FailsOnceReady({
            id: PLACE.taskId,
            props: {
              repoId: PLACE.repoId,
              path: PLACE.path,
              branch: PLACE.branch,
              startRef: null,
              status: kind === "checkout" ? "ready" : "creating",
              kind,
              detachedCommit: null,
              failure: null,
              launchNote: null,
            },
            createdAt: at,
            updatedAt: at,
          }),
      ),
    },
    {
      name: "a checkout made as a worktree of its own",
      laws: ["a-checkout-owns-no-folder"],
      driver: driverWith((_kind, at) => startOf("worktree", at)),
    },
  ],
};

oracleSuite(ORACLE);

const FIRST_INSTANT = 1_000_000;

function isInstant(value: number): boolean {
  return value >= FIRST_INSTANT;
}

exhaustiveSuite<History, WorktreeKind, WorktreeFailure | null>(ORACLE, {
  starts: { "a worktree": "worktree", "a checkout": "checkout" },
  actions: {
    ready: null,
    ...Object.fromEntries(
      FAILURES.map((failure) => [`fail as ${failure}`, failure]),
    ),
  },
  history: ({ start, actions }) => ({
    kind: start,
    at: FIRST_INSTANT,
    actions: actions.map((failure, index) => ({
      failure,
      at: FIRST_INSTANT + index + 1,
    })),
  }),
  admissible: null,
  state: {
    model: (history) =>
      ranked(
        [
          simulate(history).model,
          history.actions.at(-1)?.at ?? history.at,
          history.actions.length > 0,
        ],
        isInstant,
      ),
    observed: (trace) =>
      ranked(
        trace.findLast(({ checkpoint }) => checkpoint !== "known")?.value,
        isInstant,
      ),
  },
});
