import type { RestoreRun } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  namedFiles,
  restoreStepLabel,
  type RestoreStepView,
  restoreStepsOf,
} from "~/lib/restore-steps";

function runAt(step: RestoreRun["step"], change: Partial<RestoreRun> = {}) {
  return {
    kind: "task",
    step,
    failure: null,
    sessionId: "6f1c0b55-1d43-4f45-9a43-3c1d5bb0f2a1",
    worktree: {
      path: "/Users/ada/Verdikt/worktrees/api-tasks/fix-auth",
      shown: "~/Verdikt/worktrees/api-tasks/fix-auth",
      branch: "fix-auth",
      base: null,
    },
    documents: { count: null, folder: ".verdikt/artifacts" },
    port: 4310,
    ...change,
  } satisfies RestoreRun;
}

function code(text: string) {
  return { text, code: true };
}

function prose(text: string) {
  return { text, code: false };
}

function detailText(steps: RestoreStepView[], at: number) {
  return steps[at]?.detail?.map(({ text }) => text).join("") ?? null;
}

describe("restoreStepsOf", () => {
  it("shows the worktree being recreated, at the same path and branch, and the other steps next", () => {
    expect(
      restoreStepsOf(runAt("worktree"), {
        sessionTitle: "Fix the login",
        onCheckout: false,
      }),
    ).toEqual([
      {
        step: "worktree",
        state: "now",
        label: "Recreating the worktree…",
        detail: [
          code("~/Verdikt/worktrees/api-tasks/fix-auth"),
          prose(" · on "),
          code("fix-auth"),
        ],
      },
      {
        step: "documents",
        state: "next",
        label: "Putting the documents back",
        detail: [code(".verdikt/artifacts")],
      },
      {
        step: "launch",
        state: "next",
        label: "Running launch",
        detail: [code(".verdikt/launch.sh · VERDIKT_PORT=4310")],
      },
      {
        step: "resume",
        state: "next",
        label: "Resuming the conversation",
        detail: [code("claude --resume"), prose(" · Fix the login")],
      },
    ]);
  });

  it("marks the steps before the current one done, with their done labels and how many documents came back", () => {
    const steps = restoreStepsOf(
      runAt("launch", {
        documents: { count: 3, folder: ".verdikt/artifacts" },
      }),
      { sessionTitle: "Fix the login", onCheckout: false },
    );

    expect(steps.map(({ state, label }) => [state, label])).toEqual([
      ["done", "Worktree recreated"],
      ["done", "Documents put back"],
      ["now", "Running launch…"],
      ["next", "Resuming the conversation"],
    ]);
    expect(steps[1]?.detail).toEqual([
      prose("3 documents in "),
      code(".verdikt/artifacts"),
    ]);
  });

  it("counts a single document in the singular", () => {
    const steps = restoreStepsOf(
      runAt("resume", { documents: { count: 1, folder: "docs" } }),
      { sessionTitle: null, onCheckout: false },
    );

    expect(detailText(steps, 1)).toBe("1 document in docs");
    expect(steps[3]).toEqual({
      step: "resume",
      state: "now",
      label: "Resuming the conversation…",
      detail: null,
    });
  });

  it("gives the resume step no detail when there is no session to resume", () => {
    expect(
      restoreStepsOf(runAt("worktree"), {
        sessionTitle: null,
        onCheckout: false,
      })[3],
    ).toEqual({
      step: "resume",
      state: "next",
      label: "Resuming the conversation",
      detail: null,
    });
  });

  it("names only the documents folder while it does not know how many documents come back", () => {
    const steps = restoreStepsOf(
      runAt("documents", { documents: { count: null, folder: "docs" } }),
      { sessionTitle: null, onCheckout: false },
    );

    expect(steps[1]).toEqual({
      step: "documents",
      state: "now",
      label: "Putting the documents back…",
      detail: [code("docs")],
    });
  });

  it("names launch without a port when the task has none", () => {
    expect(
      detailText(
        restoreStepsOf(runAt("launch", { port: null }), {
          sessionTitle: null,
          onCheckout: false,
        }),
        2,
      ),
    ).toBe(".verdikt/launch.sh");
  });

  it("gives no detail to the worktree and documents steps when the worktree has no row left", () => {
    const steps = restoreStepsOf(
      runAt("worktree", {
        worktree: { path: "", shown: "", branch: "", base: null },
        documents: { count: null, folder: "" },
      }),
      { sessionTitle: null, onCheckout: false },
    );

    expect(steps[0]?.detail).toBeNull();
    expect(steps[1]?.detail).toBeNull();
  });

  it("shows a failed step by its cause, without an ellipsis, and the steps after it next", () => {
    const steps = restoreStepsOf(
      runAt("worktree", {
        failure: { cause: "path-occupied", detail: null },
      }),
      { sessionTitle: "Fix the login", onCheckout: false },
    );

    expect(steps[0]).toEqual({
      step: "worktree",
      state: "failed",
      label: "Recreating the worktree",
      detail: [prose("Something already sits where the worktree would go.")],
    });
    expect(steps.slice(1).map(({ state }) => state)).toEqual([
      "next",
      "next",
      "next",
    ]);
  });

  it("shows a new worktree being created from the base, then created", () => {
    const base = { ...runAt("worktree").worktree, base: "main" };
    const now = restoreStepsOf(
      runAt("worktree", { kind: "new-worktree", worktree: base }),
      { sessionTitle: null, onCheckout: false },
    );
    const done = restoreStepsOf(
      runAt("documents", { kind: "new-worktree", worktree: base }),
      { sessionTitle: null, onCheckout: false },
    );

    expect(now[0]).toEqual({
      step: "worktree",
      state: "now",
      label: "Creating a new worktree…",
      detail: [
        code("~/Verdikt/worktrees/api-tasks/fix-auth"),
        prose(" · from "),
        code("main"),
      ],
    });
    expect(done[0]?.label).toBe("New worktree created");
    expect(now.slice(1).map(({ label }) => label)).toEqual([
      "Putting the documents back",
      "Running launch",
      "Resuming the conversation",
    ]);
  });

  it("names HEAD as the base of a new worktree when the repository has none", () => {
    expect(
      detailText(
        restoreStepsOf(runAt("worktree", { kind: "new-worktree" }), {
          sessionTitle: null,
          onCheckout: false,
        }),
        0,
      ),
    ).toBe("~/Verdikt/worktrees/api-tasks/fix-auth · from HEAD");
  });

  it("shows a restore of the worktree like the restore of a task", () => {
    expect(
      restoreStepsOf(runAt("worktree", { kind: "worktree" }), {
        sessionTitle: null,
        onCheckout: false,
      }),
    ).toEqual(
      restoreStepsOf(runAt("worktree"), {
        sessionTitle: null,
        onCheckout: false,
      }),
    );
  });

  it.each([
    [
      "branch-elsewhere",
      "/repos/other",
      "Its branch is checked out at /repos/other.",
    ],
    ["branch-missing", null, "Its branch no longer exists in the repository."],
    [
      "branch-unavailable",
      null,
      "Git refused the branch this task would work on.",
    ],
    ["locked-by-other", null, "Another Git process holds the repository."],
    [
      "repo-missing",
      null,
      "The repository is no longer where Verdikt found it.",
    ],
    [
      "base-missing",
      null,
      "The repository has no branch to start the worktree from.",
    ],
    ["git-missing", null, "Git is not installed on this device."],
    ["git-too-old", null, "The git on this device is too old."],
    ["timed-out", null, "Git took too long to create the worktree."],
    ["interrupted", null, "Verdikt stopped before this step finished."],
    ["unknown", null, "Git refused to recreate the worktree."],
  ] as const)("says why the step failed for %s", (...[cause, detail, text]) => {
    const steps = restoreStepsOf(
      runAt("documents", { failure: { cause, detail } }),
      { sessionTitle: null, onCheckout: false },
    );

    expect(steps[1]?.state).toBe("failed");
    expect(detailText(steps, 1)).toBe(text);
  });
});

describe("restoreStepsOf, on a task that works in the checkout", () => {
  it("goes back to the checkout, then to the conversation, with nothing said of a worktree", () => {
    expect(
      restoreStepsOf(runAt("worktree"), {
        sessionTitle: "Tidy",
        onCheckout: true,
      }),
    ).toMatchObject([
      { step: "worktree", state: "now", label: "Going back to your checkout…" },
      { step: "resume", state: "next", label: "Resuming the conversation" },
    ]);
    expect(
      restoreStepsOf(runAt("launch"), {
        sessionTitle: "Tidy",
        onCheckout: true,
      }),
    ).toMatchObject([
      { step: "worktree", state: "done", label: "Back in your checkout" },
      { step: "resume", state: "next" },
    ]);
    expect(restoreStepLabel("worktree", true)).toBe(
      "Going back to your checkout",
    );
  });

  it("shows the step it stopped at with its cause, with nothing said of a worktree", () => {
    const steps = restoreStepsOf(
      { ...runAt("documents"), failure: { cause: "unknown", detail: null } },
      { sessionTitle: "Tidy", onCheckout: true },
    );

    expect(steps).toMatchObject([
      { step: "worktree", state: "done" },
      {
        step: "documents",
        state: "failed",
        detail: [{ text: "This step could not finish." }],
      },
      { step: "resume", state: "next" },
    ]);
  });
});

it("says where the uncommitted files are kept, and how to get them back, when the branch is gone", () => {
  const steps = restoreStepsOf(
    runAt("worktree", {
      failure: {
        cause: "branch-missing",
        detail: "0123456789abcdef0123456789abcdef01234567",
      },
    }),
    { sessionTitle: null, onCheckout: false },
  );

  expect(detailText(steps, 0)).toBe(
    "Its branch no longer exists in the repository. The uncommitted files are kept in commit 0123456789. To get them back, run git branch fix-auth 0123456789^ in the repository, then try again.",
  );
});

describe("namedFiles", () => {
  it("names every file up to five, then counts the others", () => {
    expect(namedFiles(["a", "b"])).toBe("a, b");
    expect(namedFiles(["a", "b", "c", "d", "e", "f", "g"])).toBe(
      "a, b, c, d, e and 2 more",
    );
  });
});

describe("restoreStepLabel", () => {
  it("names each step as it is shown while it runs", () => {
    expect(
      (["worktree", "documents", "launch", "resume"] as const).map((step) =>
        restoreStepLabel(step, false),
      ),
    ).toEqual([
      "Recreating the worktree",
      "Putting the documents back",
      "Running launch",
      "Resuming the conversation",
    ]);
  });
});
