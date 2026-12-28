import { SessionStatusDomainService } from "@repo/core/modules/session/domain/services/session-status/session-status.domain-service";
import {
  type HookFacts,
  type LiveStatus,
  SESSION_STATUSES,
  type SessionStatus,
  type StatusChange,
} from "@repo/core/modules/session/domain/session/session.types";
import { describe, expect, it } from "vitest";

const rule = new SessionStatusDomainService();

const NO_FACTS: HookFacts = {
  permissionMode: null,
  conversationId: null,
  conversationFile: null,
  toolUseId: null,
  toolName: null,
  toolInputDigest: null,
  agentId: null,
  notificationType: null,
  interrupted: false,
  writtenFile: null,
  lastAssistantMessage: null,
  promptId: null,
  skillCall: null,
  switchedModel: null,
  effortLevel: null,
  workflowRunId: null,
  workflowScriptPath: null,
  workflowRunning: false,
};

function fresh(status: SessionStatus = "idle"): LiveStatus {
  return {
    status,
    markedUnread: false,
    pending: [],
    tools: [],
    endAnnounced: false,
    starting: false,
  };
}

function marked(status: SessionStatus = "idle"): LiveStatus {
  return { ...fresh(status), markedUnread: true };
}

function report(
  event: string,
  { viewed = false, ...facts }: Partial<HookFacts> & { viewed?: boolean } = {},
): StatusChange {
  return { kind: "report", event, facts: { ...NO_FACTS, ...facts }, viewed };
}

function tool(id: string, name = "Bash") {
  return {
    toolUseId: id,
    toolName: name,
    toolInputDigest: `input-${id}`,
    agentId: null,
  };
}

function replay(
  changes: readonly StatusChange[],
  from: LiveStatus = fresh(),
): LiveStatus {
  return changes.reduce((live, change) => rule.next(live, change), from);
}

function statusAfter(
  changes: readonly StatusChange[],
  from: LiveStatus = fresh(),
): SessionStatus {
  return replay(changes, from).status;
}

describe("SessionStatusDomainService", () => {
  describe("a prompt", () => {
    it.each(["idle", "unread", "failed", "needs-input"] as const)(
      "turns a session %s to working, and forgets its requests",
      (status) => {
        const after = replay([report("UserPromptSubmit")], {
          ...fresh(status),
          pending: [{ toolUseId: null, agentId: null }],
        });

        expect(after.status).toBe("working");
        expect(after.pending).toEqual([]);
      },
    );
  });

  describe("a tool that starts", () => {
    it.each(["idle", "unread", "failed"] as const)(
      "turns a session %s to working",
      (status) => {
        expect(
          statusAfter([report("PreToolUse", tool("a"))], fresh(status)),
        ).toBe("working");
      },
    );

    it("clears a request when the next tool starts", () => {
      expect(
        statusAfter([
          report("PreToolUse", tool("a")),
          report("PermissionRequest", {
            toolName: "Bash",
            toolInputDigest: "input-a",
          }),
          report("PreToolUse", tool("b", "Read")),
        ]),
      ).toBe("working");
    });

    it("needs input when the tool asks the user a question, until that tool is done", () => {
      const asked = replay([
        report("UserPromptSubmit"),
        report("PreToolUse", tool("q", "AskUserQuestion")),
      ]);

      expect(asked.status).toBe("needs-input");
      expect(asked.pending).toEqual([{ toolUseId: "q", agentId: null }]);
      expect(
        statusAfter([report("PostToolUse", { toolUseId: "q" })], asked),
      ).toBe("working");
    });

    it("keeps at most 32 tools in mind", () => {
      const changes = Array.from({ length: 40 }, (_, index) =>
        report("PreToolUse", tool(String(index))),
      );

      expect(replay(changes).tools).toHaveLength(32);
    });
  });

  describe("the requests of several agents", () => {
    it("keeps a question waiting while a subagent runs a tool", () => {
      const after = replay([
        report("UserPromptSubmit"),
        report("PreToolUse", tool("s1", "Task")),
        report("PreToolUse", tool("q", "AskUserQuestion")),
        report("PreToolUse", { ...tool("b", "Bash"), agentId: "sub" }),
        report("PostToolUse", { toolUseId: "b", agentId: "sub" }),
      ]);

      expect(after.status).toBe("needs-input");
      expect(after.pending).toEqual([{ toolUseId: "q", agentId: null }]);
    });

    it("adds a question to a subagent's permission request instead of replacing it", () => {
      const after = replay([
        report("UserPromptSubmit"),
        report("PreToolUse", { ...tool("b", "Bash"), agentId: "sub" }),
        report("PermissionRequest", {
          toolName: "Bash",
          toolInputDigest: "input-b",
          agentId: "sub",
        }),
        report("PreToolUse", tool("q", "AskUserQuestion")),
      ]);

      expect(after.status).toBe("needs-input");
      expect(after.pending).toEqual([
        { toolUseId: "b", agentId: "sub" },
        { toolUseId: "q", agentId: null },
      ]);
    });

    it("needs input until the last request is answered", () => {
      const asked = replay([
        report("UserPromptSubmit"),
        report("PreToolUse", { ...tool("b", "Bash"), agentId: "sub" }),
        report("PermissionRequest", {
          toolName: "Bash",
          toolInputDigest: "input-b",
          agentId: "sub",
        }),
        report("PreToolUse", tool("q", "AskUserQuestion")),
      ]);
      const answered = replay(
        [report("PostToolUse", { toolUseId: "q" })],
        asked,
      );

      expect(answered.status).toBe("needs-input");
      expect(
        statusAfter(
          [report("PostToolUse", { toolUseId: "b", agentId: "sub" })],
          answered,
        ),
      ).toBe("working");
    });

    it("clears only the requests of the agent whose next tool starts", () => {
      const after = replay([
        report("UserPromptSubmit"),
        report("Elicitation"),
        report("PreToolUse", { ...tool("c", "Bash"), agentId: "other" }),
        report("PermissionRequest", {
          toolName: "Write",
          toolInputDigest: "x",
          agentId: "sub",
        }),
        report("PreToolUse", { ...tool("d", "Read"), agentId: "sub" }),
      ]);

      expect(after.status).toBe("needs-input");
      expect(after.pending).toEqual([{ toolUseId: null, agentId: null }]);
      expect(
        statusAfter([report("PreToolUse", tool("e", "Read"))], after),
      ).toBe("working");
    });

    it("keeps another agent's unpaired request when a subagent's tool ends", () => {
      expect(
        statusAfter([
          report("UserPromptSubmit"),
          report("PreToolUse", { ...tool("b", "Bash"), agentId: "sub" }),
          report("Elicitation"),
          report("PostToolUseFailure", { toolUseId: "b", agentId: "sub" }),
        ]),
      ).toBe("needs-input");
    });

    it("works again once a subagent whose request was refused stops", () => {
      const after = replay([
        report("UserPromptSubmit"),
        report("PreToolUse", { ...tool("b", "Bash"), agentId: "sub" }),
        report("PermissionRequest", {
          toolName: "Bash",
          toolInputDigest: "input-b",
          agentId: "sub",
        }),
        report("SubagentStop", { agentId: "sub" }),
      ]);

      expect(after.status).toBe("working");
      expect(after.pending).toEqual([]);
    });

    it("keeps the requests of the other agents when a subagent stops", () => {
      const after = replay([
        report("UserPromptSubmit"),
        report("PreToolUse", tool("q", "AskUserQuestion")),
        report("PreToolUse", { ...tool("b", "Bash"), agentId: "sub" }),
        report("SubagentStop", { agentId: "sub" }),
      ]);

      expect(after.status).toBe("needs-input");
      expect(after.pending).toEqual([{ toolUseId: "q", agentId: null }]);
    });

    it("keeps the main agent's requests on a SubagentStop that names no agent", () => {
      expect(
        statusAfter([
          report("UserPromptSubmit"),
          report("PreToolUse", tool("q", "AskUserQuestion")),
          report("SubagentStop"),
        ]),
      ).toBe("needs-input");
    });

    it.each(["idle", "unread", "failed"] as const)(
      "leaves a session %s as it is when a subagent stops",
      (status) => {
        expect(
          statusAfter(
            [report("SubagentStop", { agentId: "sub" })],
            fresh(status),
          ),
        ).toBe(status);
      },
    );

    it("pairs a permission request with a tool of the same agent", () => {
      const after = replay([
        report("PreToolUse", { ...tool("a", "Bash"), agentId: "sub" }),
        report("PreToolUse", {
          ...tool("m"),
          toolInputDigest: "input-a",
        }),
        report("PermissionRequest", {
          toolName: "Bash",
          toolInputDigest: "input-a",
          agentId: "sub",
        }),
      ]);

      expect(after.pending).toEqual([{ toolUseId: "a", agentId: "sub" }]);
    });
  });

  describe("a permission request", () => {
    it("needs input, paired with the last tool of the same name and input", () => {
      const after = replay([
        report("PreToolUse", tool("a")),
        report("PermissionRequest", {
          toolName: "Bash",
          toolInputDigest: "input-a",
        }),
      ]);

      expect(after.status).toBe("needs-input");
      expect(after.pending).toEqual([{ toolUseId: "a", agentId: null }]);
    });

    it("needs input, unpaired, when no tool matches it", () => {
      const after = replay([
        report("PreToolUse", tool("a")),
        report("PermissionRequest", {
          toolName: "Write",
          toolInputDigest: "x",
        }),
      ]);

      expect(after.status).toBe("needs-input");
      expect(after.pending).toEqual([{ toolUseId: null, agentId: null }]);
    });

    it("keeps needing input when another tool started in parallel ends first", () => {
      expect(
        statusAfter([
          report("UserPromptSubmit"),
          report("PreToolUse", tool("a", "Read")),
          report("PreToolUse", tool("b")),
          report("PermissionRequest", {
            toolName: "Bash",
            toolInputDigest: "input-b",
          }),
          report("PostToolUse", { toolUseId: "a" }),
        ]),
      ).toBe("needs-input");
    });

    it("works again once the paired tool is done", () => {
      expect(
        statusAfter([
          report("PreToolUse", tool("b")),
          report("PermissionRequest", {
            toolName: "Bash",
            toolInputDigest: "input-b",
          }),
          report("PostToolUse", { toolUseId: "b" }),
        ]),
      ).toBe("working");
    });

    it("works again once a tool failed, and an unpaired request goes with it", () => {
      expect(
        statusAfter([
          report("PreToolUse", tool("b")),
          report("PermissionRequest", {
            toolName: "Other",
            toolInputDigest: "z",
          }),
          report("PostToolUseFailure", { toolUseId: "b" }),
        ]),
      ).toBe("working");
    });
  });

  it("needs input on an elicitation", () => {
    expect(
      statusAfter([report("UserPromptSubmit"), report("Elicitation")]),
    ).toBe("needs-input");
  });

  describe("a tool that ends", () => {
    it.each(["idle", "unread", "failed"] as const)(
      "never turns a session %s to working",
      (status) => {
        expect(
          statusAfter(
            [report("PostToolUse", { toolUseId: "a" })],
            fresh(status),
          ),
        ).toBe(status);
      },
    );

    it("leaves working for idle when the user interrupted the tool", () => {
      expect(
        statusAfter([
          report("PreToolUse", tool("a")),
          report("PostToolUseFailure", { toolUseId: "a", interrupted: true }),
        ]),
      ).toBe("idle");
    });

    it("leaves needs input for idle when the user interrupted the tool, and forgets its requests", () => {
      const after = replay([
        report("PreToolUse", tool("a")),
        report("PermissionRequest", {
          toolName: "Bash",
          toolInputDigest: "input-a",
        }),
        report("PostToolUseFailure", { toolUseId: "a", interrupted: true }),
      ]);

      expect(after.status).toBe("idle");
      expect(after.pending).toEqual([]);
    });

    it.each(["idle", "unread", "failed"] as const)(
      "a late interruption leaves a session %s as it is",
      (status) => {
        const after = replay(
          [report("PostToolUseFailure", { toolUseId: "a", interrupted: true })],
          { ...fresh(status), tools: [tool("a")] },
        );

        expect(after.status).toBe(status);
        expect(after.tools).toEqual([]);
      },
    );
  });

  describe("whether a reply moved", () => {
    it.each([
      { from: "idle", to: "working", moved: true },
      { from: "unread", to: "needs-input", moved: true },
      { from: "working", to: "idle", moved: true },
      { from: "needs-input", to: "unread", moved: true },
      { from: "working", to: "needs-input", moved: false },
      { from: "needs-input", to: "working", moved: false },
      { from: "working", to: "failed", moved: false },
      { from: "idle", to: "failed", moved: false },
      { from: "unread", to: "idle", moved: false },
    ] as const)("from $from to $to: $moved", ({ from, to, moved }) => {
      expect(rule.replyMoved(from, to)).toBe(moved);
    });
  });

  describe("a notification", () => {
    it.each([
      "permission_prompt",
      "elicitation_dialog",
      "elicitation_url_dialog",
      "agent_needs_input",
    ])("%s needs input while working", (notificationType) => {
      expect(
        statusAfter([
          report("UserPromptSubmit"),
          report("Notification", { notificationType }),
        ]),
      ).toBe("needs-input");
    });

    it.each(["idle", "unread", "failed"] as const)(
      "a late permission notification leaves a session %s as it is",
      (status) => {
        expect(
          statusAfter(
            [report("Notification", { notificationType: "permission_prompt" })],
            fresh(status),
          ),
        ).toBe(status);
      },
    );

    it("idle_prompt ends a reply nobody saw as unread, and never needs input", () => {
      expect(
        statusAfter([
          report("UserPromptSubmit"),
          report("Notification", { notificationType: "idle_prompt" }),
        ]),
      ).toBe("unread");
      expect(
        statusAfter([
          report("Notification", { notificationType: "idle_prompt" }),
        ]),
      ).toBe("idle");
    });

    it.each(["auth_success", "agent_completed"])(
      "%s changes nothing",
      (notificationType) => {
        expect(
          statusAfter([
            report("UserPromptSubmit"),
            report("Notification", { notificationType }),
          ]),
        ).toBe("working");
      },
    );
  });

  describe("the end of a reply", () => {
    it("is idle on the session the user looks at", () => {
      expect(
        statusAfter([
          report("UserPromptSubmit"),
          report("Stop", { viewed: true }),
        ]),
      ).toBe("idle");
    });

    it("is unread on a session nobody looks at, and forgets its requests", () => {
      const after = replay([
        report("UserPromptSubmit"),
        report("Elicitation"),
        report("Stop"),
      ]);

      expect(after.status).toBe("unread");
      expect(after.pending).toEqual([]);
    });

    it("fails on StopFailure", () => {
      expect(
        statusAfter([report("UserPromptSubmit"), report("StopFailure")]),
      ).toBe("failed");
    });
  });

  describe("SessionEnd", () => {
    it.each(["working", "needs-input"] as const)(
      "turns a session %s idle and is kept in mind",
      (status) => {
        const after = replay([report("SessionEnd")], fresh(status));

        expect(after.status).toBe("idle");
        expect(after.endAnnounced).toBe(true);
      },
    );

    it("keeps an unread session unread", () => {
      expect(statusAfter([report("SessionEnd")], fresh("unread"))).toBe(
        "unread",
      );
    });
  });

  describe("a report that starts work", () => {
    it.each([
      ["UserPromptSubmit", {}],
      ["PreToolUse", { toolName: "Bash" }],
      ["PreToolUse", { toolName: "AskUserQuestion" }],
      ["PermissionRequest", { toolName: "Bash" }],
      ["Elicitation", {}],
    ] as const)("is %s, which leaves nothing at rest", (event, facts) => {
      expect(rule.startsWork({ event, facts: { ...NO_FACTS, ...facts } })).toBe(
        true,
      );
    });

    it.each([
      ["PostToolUse", {}],
      ["PostToolUseFailure", {}],
      ["Notification", { notificationType: "permission_prompt" }],
      ["Stop", {}],
      ["StopFailure", {}],
      ["SessionEnd", {}],
      ["SubagentStop", {}],
    ] as const)("is not %s", (event, facts) => {
      expect(rule.startsWork({ event, facts: { ...NO_FACTS, ...facts } })).toBe(
        false,
      );
    });
  });

  it("ignores an event it does not know", () => {
    expect(
      statusAfter([report("UserPromptSubmit"), report("CwdChanged")]),
    ).toBe("working");
  });

  describe("a start", () => {
    it("keeps unread, turns failed back to idle, and forgets the last start", () => {
      const failed: LiveStatus = {
        status: "failed",
        markedUnread: false,
        pending: [{ toolUseId: null, agentId: null }],
        tools: [tool("a")],
        endAnnounced: true,
        starting: false,
      };

      expect(replay([{ kind: "started" }], failed)).toEqual({
        ...fresh(),
        starting: true,
      });
      expect(statusAfter([{ kind: "started" }], fresh("unread"))).toBe(
        "unread",
      );
    });
  });

  describe("a claude that has not started yet", () => {
    it("needs input while it is blocked, and is idle once it went on", () => {
      expect(statusAfter([{ kind: "started" }, { kind: "blocked" }])).toBe(
        "needs-input",
      );
      expect(
        statusAfter([
          { kind: "started" },
          { kind: "blocked" },
          { kind: "went-on" },
        ]),
      ).toBe("idle");
    });

    it("needs input again for each question it asks before its first hook", () => {
      expect(
        statusAfter([
          { kind: "started" },
          { kind: "went-on" },
          { kind: "blocked" },
          { kind: "went-on" },
          { kind: "blocked" },
        ]),
      ).toBe("needs-input");
    });

    it("is one no more once a hook reported, whatever it says next", () => {
      expect(
        statusAfter([
          { kind: "started" },
          report("UserPromptSubmit"),
          { kind: "blocked" },
        ]),
      ).toBe("working");
    });
  });

  describe("the end of the process", () => {
    const CRASH = { code: 1, signal: null, error: null };
    const CLEAN = { code: 0, signal: null, error: null };

    it.each([
      { status: "working", exit: CRASH, asked: false, expected: "failed" },
      {
        status: "working",
        exit: { code: null, signal: "SIGSEGV", error: null },
        asked: false,
        expected: "failed",
      },
      {
        status: "idle",
        exit: { code: null, signal: null, error: "the pty process is gone" },
        asked: false,
        expected: "failed",
      },
      { status: "unread", exit: CRASH, asked: false, expected: "failed" },
      { status: "working", exit: CLEAN, asked: false, expected: "idle" },
      { status: "needs-input", exit: CLEAN, asked: false, expected: "idle" },
      { status: "unread", exit: CLEAN, asked: false, expected: "unread" },
      { status: "failed", exit: CLEAN, asked: false, expected: "failed" },
      { status: "working", exit: CRASH, asked: true, expected: "idle" },
      { status: "unread", exit: CRASH, asked: true, expected: "unread" },
      { status: "working", exit: null, asked: true, expected: "idle" },
    ] as const)(
      "turns a session $status that exits with $exit, asked: $asked, $expected",
      ({ status, exit, asked, expected }) => {
        expect(
          statusAfter([{ kind: "exited", exit, asked }], fresh(status)),
        ).toBe(expected);
      },
    );

    it("never fails a session that announced its end first", () => {
      expect(
        statusAfter([
          report("UserPromptSubmit"),
          report("SessionEnd"),
          { kind: "exited", exit: CRASH, asked: false },
        ]),
      ).toBe("idle");
    });
  });

  describe("being looked at", () => {
    it.each([
      { status: "unread", expected: "idle", opened: false },
      { status: "working", expected: "working", opened: false },
      { status: "failed", expected: "failed", opened: false },
      { status: "unread", expected: "idle", opened: true },
      { status: "working", expected: "working", opened: true },
      { status: "failed", expected: "failed", opened: true },
    ] as const)(
      "turns $status to $expected, opened: $opened",
      ({ status, expected, opened }) => {
        expect(statusAfter([{ kind: "viewed", opened }], fresh(status))).toBe(
          expected,
        );
      },
    );

    it.each(SESSION_STATUSES)(
      "clears the mark of a session %s the user opens",
      (status) => {
        expect(
          replay([{ kind: "viewed", opened: true }], marked(status))
            .markedUnread,
        ).toBe(false);
      },
    );

    it.each(SESSION_STATUSES)(
      "keeps the mark of a session %s the page shows without the user opening it",
      (status) => {
        expect(
          replay([{ kind: "viewed", opened: false }], marked(status))
            .markedUnread,
        ).toBe(true);
      },
    );

    it("clears the mark and the unread status together when the user opens the session", () => {
      expect(
        replay([{ kind: "viewed", opened: true }], marked("unread")),
      ).toStrictEqual(fresh("idle"));
    });

    it("reads the unread status and keeps the mark of a session shown without being opened", () => {
      expect(
        replay([{ kind: "viewed", opened: false }], marked("unread")),
      ).toStrictEqual(marked("idle"));
    });
  });

  describe("being marked unread", () => {
    it.each(SESSION_STATUSES)(
      "marks a session %s and leaves its status alone",
      (status) => {
        const live: LiveStatus = {
          ...fresh(status),
          pending: [{ toolUseId: "a", agentId: null }],
          tools: [tool("a")],
          endAnnounced: true,
        };

        expect(rule.next(live, { kind: "marked-unread" })).toStrictEqual({
          ...live,
          markedUnread: true,
        });
      },
    );

    it.each([
      {
        name: "a prompt",
        change: report("UserPromptSubmit"),
        from: "idle",
        to: "working",
      },
      {
        name: "a tool that starts",
        change: report("PreToolUse", tool("a")),
        from: "idle",
        to: "working",
      },
      {
        name: "a tool that ends",
        change: report("PostToolUse", tool("a")),
        from: "working",
        to: "working",
      },
      {
        name: "a request",
        change: report("Elicitation"),
        from: "working",
        to: "needs-input",
      },
      {
        name: "a reply that ends unseen",
        change: report("Stop"),
        from: "working",
        to: "unread",
      },
      {
        name: "a reply that ends on screen",
        change: report("Stop", { viewed: true }),
        from: "working",
        to: "idle",
      },
      {
        name: "a reply that fails",
        change: report("StopFailure"),
        from: "working",
        to: "failed",
      },
      {
        name: "SessionEnd",
        change: report("SessionEnd"),
        from: "working",
        to: "idle",
      },
      {
        name: "a start",
        change: { kind: "started" },
        from: "failed",
        to: "idle",
      },
      {
        name: "the end of the process",
        change: { kind: "exited", exit: null, asked: true },
        from: "working",
        to: "idle",
      },
      {
        name: "a process that fails",
        change: {
          kind: "exited",
          exit: { code: 1, signal: null, error: null },
          asked: false,
        },
        from: "working",
        to: "failed",
      },
      {
        name: "an interruption",
        change: { kind: "interrupted" },
        from: "working",
        to: "idle",
      },
      {
        name: "a reply claude says is done",
        change: { kind: "replied", viewed: true },
        from: "working",
        to: "idle",
      },
    ] as const)("keeps the mark through $name", ({ change, from, to }) => {
      const after = rule.next(marked(from), change);

      expect(after.markedUnread).toBe(true);
      expect(after.status).toBe(to);
    });

    it("does not count as a reply that moved", () => {
      expect(rule.replyMoved("idle", "unread")).toBe(false);
    });
  });

  describe("real sequences", () => {
    it("a reply with a tool that asks permission, in order", () => {
      const statuses: SessionStatus[] = [];
      [
        report("UserPromptSubmit"),
        report("PreToolUse", tool("a")),
        report("PermissionRequest", {
          toolName: "Bash",
          toolInputDigest: "input-a",
        }),
        report("Notification", { notificationType: "permission_prompt" }),
        report("PostToolUse", { toolUseId: "a" }),
        report("Stop"),
      ].reduce((live, change) => {
        const next = rule.next(live, change);
        statuses.push(next.status);
        return next;
      }, fresh());

      expect(statuses).toEqual([
        "working",
        "working",
        "needs-input",
        "needs-input",
        "working",
        "unread",
      ]);
    });

    it("a reply interrupted by the user, with no Stop, leaves working at idle_prompt", () => {
      expect(
        statusAfter([
          report("UserPromptSubmit"),
          report("PreToolUse", tool("a")),
          report("Notification", { notificationType: "idle_prompt" }),
        ]),
      ).toBe("unread");
    });
  });
  describe("a reply claude says the user interrupted", () => {
    it.each(["working", "needs-input"] as const)(
      "ends a session %s at idle, and forgets its requests",
      (status) => {
        const after = replay([{ kind: "interrupted" }], {
          ...fresh(status),
          pending: [{ toolUseId: null, agentId: null }],
        });

        expect(after.status).toBe("idle");
        expect(after.pending).toEqual([]);
      },
    );

    it.each(["idle", "unread", "failed"] as const)(
      "leaves a session %s as it is",
      (status) => {
        expect(statusAfter([{ kind: "interrupted" }], fresh(status))).toBe(
          status,
        );
      },
    );
  });

  describe("a reply claude says is done, with no end of reply reported", () => {
    it("ends a working session at idle when it is viewed, unread elsewhere", () => {
      expect(
        statusAfter([{ kind: "replied", viewed: true }], fresh("working")),
      ).toBe("idle");
      expect(
        statusAfter([{ kind: "replied", viewed: false }], fresh("working")),
      ).toBe("unread");
    });

    it.each(["idle", "unread", "failed", "needs-input"] as const)(
      "leaves a session %s as it is",
      (status) => {
        expect(
          statusAfter([{ kind: "replied", viewed: false }], fresh(status)),
        ).toBe(status);
      },
    );
  });
});
