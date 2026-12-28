import { questionShown } from "@repo/host/command/question-shown";
import { describe, expect, it } from "vitest";

const QUESTION = {
  role: "flow",
  level: "project",
  root: "/repo",
  script: "test.sh",
  reason: "new",
  fingerprint: "abc",
  content: "echo hi\n",
  diff: null,
} as const;

const REPORT = {
  title: "It closed",
  type: "Bug",
  writer: null,
  sections: [{ kind: "words", text: "It closed on its own." }],
} as const;

const NONE = { review: null, calls: [], details: [] };

describe("questionShown", () => {
  it("shows nothing more when one sentence is enough", () => {
    expect(questionShown(NONE)).toBeNull();
    expect(questionShown({ ...NONE, details: ["To colleagues"] })).toBeNull();
  });

  it("shows the scripts a flow asks to trust, among the calls it plans", () => {
    expect(
      questionShown({
        review: "scripts",
        calls: [
          { procedure: "flow.runAgain", input: { runId: "run-1" } },
          {
            procedure: "flow.trustAgain",
            input: { runId: "run-1", questions: [QUESTION] },
          },
        ],
        details: ["Scripts: test.sh"],
      }),
    ).toEqual({
      kind: "scripts",
      questions: [QUESTION],
      tools: [],
      covered: [],
      flowTrusts: [],
      test: false,
    });
  });

  it("has its text read when no script of it waits any more", () => {
    const input = { questions: [], tools: [], covered: [], flowTrusts: [] };
    for (const calls of [[], [{ procedure: "automation.approve", input }]]) {
      expect(
        questionShown({ review: "scripts", calls, details: ["No script"] }),
      ).toEqual({ kind: "text", text: "No script", about: "scripts" });
    }
  });

  it("says a script is trusted for a step test", () => {
    expect(
      questionShown({
        ...NONE,
        review: "scripts",
        calls: [
          {
            procedure: "flow.trustStepTest",
            input: { questions: [QUESTION] },
          },
        ],
      }),
    ).toMatchObject({ kind: "scripts", test: true });
  });

  it("points at the script of a repo", () => {
    const input = {
      taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
      script: "launch",
      fingerprint: "abc",
    };
    expect(
      questionShown({
        ...NONE,
        review: "scripts",
        calls: [{ procedure: "script.trust", input }],
      }),
    ).toEqual({ kind: "script", ...input });
  });

  it("shows the report to read before it is published", () => {
    expect(
      questionShown({
        ...NONE,
        review: "report",
        calls: [{ procedure: "problemReport.create", input: REPORT }],
      }),
    ).toEqual({ kind: "report", report: REPORT });
  });

  it("shows apart what a step goes on with, and a detail of several lines", () => {
    expect(
      questionShown({ ...NONE, review: "step", details: ["git push"] }),
    ).toEqual({ kind: "text", text: "git push", about: "step" });
    expect(questionShown({ ...NONE, details: ["one\ntwo"] })).toEqual({
      kind: "text",
      text: "one\ntwo",
      about: "details",
    });
  });
});
