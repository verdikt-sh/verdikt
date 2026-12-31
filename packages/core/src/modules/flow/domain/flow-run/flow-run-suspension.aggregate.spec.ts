import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowStepEndedWellException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import type {
  FlowSnapshot,
  RouteTarget,
  SnapshotStep,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { describe, expect, it } from "vitest";

const PERSON = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

const LAUNCHED = new Date("2026-12-01T10:00:00.000Z");
const HANDED = new Date("2026-12-01T10:05:00.000Z");
const ANSWERED = new Date("2026-12-01T10:09:00.000Z");

const END: RouteTarget = { kind: "end" };

function table(edges: Record<string, RouteTarget>): StepRoute {
  return {
    answer: null,
    max: null,
    next: {
      kind: "table",
      edges: Object.entries(edges).map(([answer, to]) => ({ answer, to })),
    },
  };
}

function skill(id: string, confirm = false): SnapshotStep {
  return {
    kind: "skill",
    mcp: [],
    tools: [],
    agent: null,
    notify: null,
    confirm,
    foreach: null,
    variantStep: null,
    id,
    skill: id,
    args: null,
    transition: "goes-on",
    model: "opus",
    effort: "high",
    session: "new",
    outputs: null,
    route: null,
  };
}

function script(id: string): SnapshotStep {
  return {
    kind: "script",
    notify: null,
    confirm: true,
    foreach: null,
    variantStep: null,
    id,
    script: {
      level: "project",
      root: "/code/platform",
      path: `scripts/${id}.sh`,
      fingerprint: "f1",
      content: "exit 0\n",
    },
    timeoutMs: 600_000,
    transition: "goes-on",
    outputs: null,
    route: null,
    secrets: [],
  };
}

const ASK: SnapshotStep = {
  kind: "ask",
  notify: null,
  id: "ask",
  question: "Open the PR as a draft?",
  fields: [
    { name: "note", type: "text", label: null, required: false, options: [] },
    {
      name: "scope",
      type: "choice",
      label: null,
      required: true,
      options: ["api", "web"],
    },
  ],
  transition: "goes-on",
  foreach: null,
  outputs: null,
  route: table({ go: { kind: "step", id: "ship" }, stop: END }),
};

function launched(...steps: SnapshotStep[]): FlowRunAggregate {
  const snapshot: FlowSnapshot = {
    name: "ship",
    argument: "",
    argumentSecret: false,
    labels: [],
    inputs: [],
    steps,
    launch: null,
    skills: null,
    brought: [],
    skillVersions: [],
    toolTrust: null,
    outside: null,
  };
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    parent: null,
    sessionId: "session-0",
    ref: { level: "project", repoPath: "/code/platform", name: "ship" },
    source: { kind: "working-tree" },
    snapshot,
    at: LAUNCHED,
  });
  run.saved();
  return run;
}

function suspendedOn(...steps: SnapshotStep[]): FlowRunAggregate {
  const run = launched(...steps);
  run.advance({ fromSeq: 0, nextSessionId: "session-1", at: HANDED });
  return run;
}

describe("FlowRunAggregate, whether it waits for a person", () => {
  it("waits on an open ask and on a pause, not while a step plays nor once stopped", () => {
    const asking = suspendedOn(skill("plan"), ASK, skill("ship"));
    expect(asking.waitsForPerson()).toBe(true);
    asking.cancel(ANSWERED);
    expect(asking.waitsForPerson()).toBe(false);

    const playing = launched(skill("plan"), skill("ship"));
    expect(playing.waitsForPerson()).toBe(false);
    playing.pause(HANDED);
    expect(playing.waitsForPerson()).toBe(true);
  });

  it("waits for no person on a step that merely failed", () => {
    const run = launched(skill("plan"), skill("ship"));
    run.stepFailed({ seq: 0, reason: "It broke.", at: HANDED });
    expect(run.waitsForPerson()).toBe(false);
    expect(run.hasOpenLanes()).toBe(false);
  });
});

describe("FlowRunAggregate, an ask step", () => {
  it("suspends the run on it, with no session", () => {
    const run = suspendedOn(skill("plan"), ASK, skill("ship"));

    expect(run.status).toBe("suspended");
    expect(run.stepAt(1)?.status).toBe("suspended");
    expect(run.stepAt(1)?.sessionId).toBeNull();
  });

  it("neither hands over from it nor takes it back while it waits", () => {
    const run = suspendedOn(skill("plan"), ASK, skill("ship"));

    expect(
      run.advance({ fromSeq: 1, nextSessionId: "session-2", at: ANSWERED }),
    ).toBeNull();
    expect(run.takeBack(1, ANSWERED)).toBe(false);
    expect(run.status).toBe("suspended");
  });

  it("ignores an answer its buttons do not name, a field it does not ask, a choice it does not offer, or a required field left empty", () => {
    const run = suspendedOn(skill("plan"), ASK, skill("ship"));
    const answers = [
      { answer: "maybe", fields: { scope: "api" } },
      { answer: "go", fields: { scope: "api", other: "x" } },
      { answer: "go", fields: { scope: "mobile" } },
      { answer: "go", fields: { note: "hi", scope: " " } },
    ];

    for (const { answer, fields } of answers) {
      expect(
        run.answered({
          answerer: PERSON,
          seq: 1,
          answer,
          fields,
          nextSessionId: "session-2",
          at: ANSWERED,
        }),
      ).toEqual({ kind: "ignored" });
    }
    expect(run.status).toBe("suspended");
  });

  it("asks again when the step is rerun, instead of running with nothing to run", () => {
    const loop = { ...table({ go: { kind: "step", id: "plan" } }), max: 1 };
    const run = suspendedOn(
      skill("plan"),
      { ...ASK, route: loop },
      skill("ship"),
    );
    const answer = {
      answerer: PERSON,
      seq: 3,
      answer: "go",
      fields: { scope: "api" },
      nextSessionId: "session-2",
      at: ANSWERED,
    };
    run.answered({ ...answer, seq: 1 });
    run.advance({ fromSeq: 2, nextSessionId: null, at: ANSWERED });
    run.answered(answer);
    expect(run.path().stop()).toMatchObject({ kind: "limit" });
    run.saved();

    expect(run.rerun({ seq: 3, sessionId: null, at: ANSWERED })).toMatchObject({
      seq: 3,
      status: "suspended",
      endedAt: null,
    });

    expect(run.status).toBe("suspended");
    expect(run.stepAt(3)).toMatchObject({
      attempt: 1,
      earlier: [{ attempt: 0, status: "success" }],
    });
    expect(run.answered(answer)).toEqual({ kind: "held" });
  });

  it("does not ask again a question answered on a paused run", () => {
    const run = suspendedOn(skill("plan"), ASK, skill("ship"));
    run.pause(HANDED);
    run.answered({
      answerer: PERSON,
      seq: 1,
      answer: "go",
      fields: { scope: "api" },
      nextSessionId: null,
      at: ANSWERED,
    });

    expect(() => run.rerun({ seq: 1, sessionId: null, at: ANSWERED })).toThrow(
      FlowStepEndedWellException,
    );
  });

  it("records the answer and its filled fields as the step's outputs, and goes where its next: sends the answer", () => {
    const run = suspendedOn(skill("plan"), ASK, skill("ship"));
    run.saved();

    const gone = run.answered({
      answerer: PERSON,
      seq: 1,
      answer: "go",
      fields: { note: " ", scope: " web " },
      nextSessionId: "session-2",
      at: ANSWERED,
    });

    expect(gone.kind).toBe("next");
    expect(run.status).toBe("running");
    expect(run.stepAt(1)?.status).toBe("success");
    expect(run.runs().outputsBefore(2)).toMatchObject({
      ask: { outputs: { scope: "web", outcome: "go" } },
    });
    expect(run.path().answerAt(1)).toBe("go");
    expect(run.currentStep()?.stepId).toBe("ship");
  });

  it("ends the run when the answer's row goes to end", () => {
    const run = suspendedOn(skill("plan"), ASK, skill("ship"));

    const gone = run.answered({
      answerer: PERSON,
      seq: 1,
      answer: "stop",
      fields: { scope: "api" },
      nextSessionId: null,
      at: ANSWERED,
    });

    expect(gone).toEqual({ kind: "over", status: "success" });
    expect(run.isOver()).toBe(true);
  });

  it("is neither approved nor rejected: it waits for an answer", () => {
    const run = suspendedOn(skill("plan"), ASK, skill("ship"));

    expect(
      run.approved({
        answerer: PERSON,
        seq: 1,
        sessionId: "session-2",
        at: ANSWERED,
      }),
    ).toBe(false);
    expect(run.rejected({ answerer: PERSON, seq: 1, at: ANSWERED })).toBe(
      false,
    );
    expect(run.status).toBe("suspended");
  });
});

describe("FlowRunAggregate, a step with confirm: true", () => {
  it("suspends the run before the step runs, with no session yet", () => {
    const run = suspendedOn(skill("plan"), skill("open-pr", true));

    expect(run.status).toBe("suspended");
    expect(run.stepAt(1)?.status).toBe("suspended");
    expect(run.stepAt(1)?.sessionId).toBeNull();
  });

  it("runs a skill step in the session it is given once approved, and only once", () => {
    const run = suspendedOn(skill("plan"), skill("open-pr", true));
    run.saved();

    expect(
      run.approved({
        answerer: PERSON,
        seq: 1,
        sessionId: "session-2",
        at: ANSWERED,
      }),
    ).toBe(true);
    expect(run.status).toBe("running");
    expect(run.stepAt(1)?.status).toBe("running");
    expect(run.stepAt(1)?.sessionId).toBe("session-2");
    expect(run.stepAt(1)?.attempt).toBe(0);
    expect(
      run.approved({
        answerer: PERSON,
        seq: 1,
        sessionId: "session-3",
        at: ANSWERED,
      }),
    ).toBe(false);
  });

  it("runs a script step with no session once approved", () => {
    const run = suspendedOn(skill("plan"), script("deploy"));

    expect(
      run.approved({
        answerer: PERSON,
        seq: 1,
        sessionId: "session-2",
        at: ANSWERED,
      }),
    ).toBe(true);
    expect(run.stepAt(1)?.status).toBe("running");
    expect(run.stepAt(1)?.sessionId).toBeNull();
  });

  it("ends the run canceled at the step once rejected", () => {
    const run = suspendedOn(skill("plan"), skill("open-pr", true));

    expect(run.rejected({ answerer: PERSON, seq: 1, at: ANSWERED })).toBe(true);
    expect(run.status).toBe("canceled");
    expect(run.stepAt(1)?.status).toBe("canceled");
    expect(run.rejected({ answerer: PERSON, seq: 1, at: ANSWERED })).toBe(
      false,
    );
  });

  it("suspends again, with no session, when its approved session fails to open", () => {
    const run = suspendedOn(skill("plan"), skill("open-pr", true));
    run.approved({
      answerer: PERSON,
      seq: 1,
      sessionId: "session-2",
      at: ANSWERED,
    });
    run.saved();

    expect(run.approvalFailed(1, ANSWERED)).toBe(true);
    expect(run.status).toBe("suspended");
    expect(run.stepAt(1)?.status).toBe("suspended");
    expect(run.stepAt(1)?.sessionId).toBeNull();
    expect(run.takenBack).toEqual([]);
    expect(run.approvalFailed(1, ANSWERED)).toBe(false);
  });

  it("does not suspend again a step that never asked for approval", () => {
    const run = launched(skill("plan"), skill("review"));
    run.advance({ fromSeq: 0, nextSessionId: "session-2", at: HANDED });

    expect(run.approvalFailed(1, ANSWERED)).toBe(false);
    expect(run.stepAt(1)?.status).toBe("running");
  });

  it("takes no answer", () => {
    const run = suspendedOn(skill("plan"), skill("open-pr", true));

    expect(
      run.answered({
        answerer: PERSON,
        seq: 1,
        answer: "ok",
        fields: {},
        nextSessionId: null,
        at: ANSWERED,
      }),
    ).toEqual({ kind: "ignored" });
  });
});
