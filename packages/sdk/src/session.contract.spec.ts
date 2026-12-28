import { describe, expect, it } from "vitest";

import {
  agentInstructionSchema,
  archiveSessionInputSchema,
  createSessionInputSchema,
  renameSessionInputSchema,
  restoreSessionInputSchema,
  sessionSchema,
  sessionScreenInputSchema,
  sessionScreenSchema,
  sessionStatusChangesSchema,
  sessionTitleChangeSchema,
  turnSessionInputSchema,
  viewSessionInputSchema,
} from "./session.contract.js";
import { createTaskInputSchema } from "./task.contract.js";

const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
} as const;

const CREATE = {
  ...CHOICES,
  id: "01890a5d-ac96-774b-bcce-b302099a8057",
  taskId: "01890a5d-ac96-774b-bcce-b302099a8058",
  prompt: "Write the tests",
};

describe("createSessionInputSchema", () => {
  it("takes a prompt of up to 100 000 characters, trimmed", () => {
    expect(
      createSessionInputSchema.parse({ ...CREATE, prompt: "  Fix it \n" })
        .prompt,
    ).toBe("Fix it");
    expect(
      createSessionInputSchema.safeParse({
        ...CREATE,
        prompt: "x".repeat(100_000),
      }).success,
    ).toBe(true);
  });

  it("refuses a prompt that is blank or longer than 100 000 characters", () => {
    for (const prompt of ["", "  \n", "x".repeat(100_001)]) {
      expect(
        createSessionInputSchema.safeParse({ ...CREATE, prompt }).success,
      ).toBe(false);
    }
  });

  it("refuses a session id the page did not mint as a UUIDv7", () => {
    expect(
      createSessionInputSchema.safeParse({
        ...CREATE,
        id: "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b",
      }).success,
    ).toBe(false);
  });
});

describe("createTaskInputSchema", () => {
  it("takes the first session with its choices, the same bound on the prompt, and the flow inputs a form filled by name", () => {
    const task = {
      id: "01890a5d-ac96-774b-bcce-b302099a8059",
      prompt: "Fix the login",
      repoId: "01890a5d-ac96-774b-bcce-b302099a8060",
      orgId: null,
      session: { ...CHOICES, id: CREATE.id },
    };

    expect(createTaskInputSchema.parse(task)).toEqual({
      ...task,
      inputs: null,
      withoutTools: [],
      askToolsOf: [],
      from: "base",
      startRef: null,
      labels: [],
    });
    expect(
      createTaskInputSchema.parse({ ...task, inputs: { issue: "NW-482" } })
        .inputs,
    ).toEqual({ issue: "NW-482" });
    expect(
      createTaskInputSchema.safeParse({
        ...task,
        prompt: "x".repeat(100_001),
      }).success,
    ).toBe(false);
    expect(
      createTaskInputSchema.safeParse({ ...task, session: CHOICES }).success,
    ).toBe(false);
  });
});

describe("sessionSchema", () => {
  it("says whether a session is on or off and when it was last active", () => {
    const session = {
      id: CREATE.id,
      title: "Write the tests",
      status: "idle",
      markedUnread: false,
      state: "off",
      lastActiveAt: "2026-11-16T10:00:00.000Z",
      conversationMissing: true,
      agent: "an-agent-of-a-newer-app",
    };

    expect(sessionSchema.parse(session)).toEqual(session);
    expect(
      sessionSchema.safeParse({ ...session, state: "paused" }).success,
    ).toBe(false);
    expect(
      sessionSchema.safeParse({ ...session, conversationMissing: undefined })
        .success,
    ).toBe(false);
  });
});

describe("turnSessionInputSchema", () => {
  it("takes a session and on or off", () => {
    expect(
      turnSessionInputSchema.safeParse({ sessionId: CREATE.id, state: "on" })
        .success,
    ).toBe(true);
    expect(
      turnSessionInputSchema.safeParse({ sessionId: CREATE.id, state: "up" })
        .success,
    ).toBe(false);
  });
});

describe("archiveSessionInputSchema", () => {
  it("takes the id of the session to archive, and nothing that is not one", () => {
    expect(archiveSessionInputSchema.parse({ sessionId: CREATE.id })).toEqual({
      sessionId: CREATE.id,
    });
    expect(
      archiveSessionInputSchema.safeParse({ sessionId: "t1s2" }).success,
    ).toBe(false);
  });
});

describe("restoreSessionInputSchema", () => {
  it("takes the session to restore and the task it goes back under, and nothing that is not an id", () => {
    const place = { taskId: CREATE.taskId, sessionId: CREATE.id };
    expect(
      restoreSessionInputSchema.parse({ ...place, smuggled: true }),
    ).toEqual(place);
    expect(
      restoreSessionInputSchema.safeParse({ ...place, taskId: "t1" }).success,
    ).toBe(false);
    expect(
      restoreSessionInputSchema.safeParse({ sessionId: CREATE.id }).success,
    ).toBe(false);
  });
});

describe("renameSessionInputSchema", () => {
  it("takes a session and its new title, trimmed", () => {
    expect(
      renameSessionInputSchema.parse({
        sessionId: CREATE.id,
        title: "  Login crash  ",
      }),
    ).toEqual({ sessionId: CREATE.id, title: "Login crash" });
  });

  it("refuses a blank title and a session id that is not a UUID", () => {
    expect(
      renameSessionInputSchema.safeParse({ sessionId: CREATE.id, title: "  " })
        .success,
    ).toBe(false);
    expect(
      renameSessionInputSchema.safeParse({ sessionId: "s1", title: "Login" })
        .success,
    ).toBe(false);
  });
});

describe("viewSessionInputSchema", () => {
  it("takes the session the page shows, or none, as a view that opens nothing", () => {
    expect(
      viewSessionInputSchema.parse({
        sessionId: "01890a5d-ac96-774b-bcce-b302099a8057",
      }),
    ).toEqual({
      sessionId: "01890a5d-ac96-774b-bcce-b302099a8057",
      opened: false,
    });
    expect(viewSessionInputSchema.parse({ sessionId: null })).toEqual({
      sessionId: null,
      opened: false,
    });
  });

  it("takes a view the user opened the session with", () => {
    expect(
      viewSessionInputSchema.parse({
        sessionId: "01890a5d-ac96-774b-bcce-b302099a8057",
        opened: true,
      }),
    ).toEqual({
      sessionId: "01890a5d-ac96-774b-bcce-b302099a8057",
      opened: true,
    });
  });

  it("refuses a session id that is not a UUID, or a missing one", () => {
    expect(viewSessionInputSchema.safeParse({ sessionId: "s1" }).success).toBe(
      false,
    );
    expect(viewSessionInputSchema.safeParse({}).success).toBe(false);
  });
});

describe("sessionStatusChangesSchema", () => {
  const CHANGE = {
    sessionId: "01890a5d-ac96-774b-bcce-b302099a8057",
    status: "needs-input",
    markedUnread: true,
    silent: false,
  };

  it("carries the new status of each session that changed, and an empty batch", () => {
    expect(sessionStatusChangesSchema.parse({ changes: [CHANGE] })).toEqual({
      changes: [CHANGE],
    });
    expect(sessionStatusChangesSchema.parse({ changes: [] })).toEqual({
      changes: [],
    });
  });

  it("refuses a change that does not say whether the session is marked unread", () => {
    expect(
      sessionStatusChangesSchema.safeParse({
        changes: [{ sessionId: CHANGE.sessionId, status: CHANGE.status }],
      }).success,
    ).toBe(false);
  });

  it("refuses a status it does not know and a field it does not name", () => {
    expect(
      sessionStatusChangesSchema.safeParse({
        changes: [{ ...CHANGE, status: "thinking" }],
      }).success,
    ).toBe(false);
    expect(
      sessionStatusChangesSchema.safeParse({
        changes: [{ ...CHANGE, at: 3 }],
      }).success,
    ).toBe(false);
  });
});

describe("sessionTitleChangeSchema", () => {
  const CHANGE = {
    sessionId: "01890a5d-ac96-774b-bcce-b302099a8057",
    title: "Login crash on Safari",
  };

  it("carries the session that took a short title, and the title", () => {
    expect(sessionTitleChangeSchema.parse(CHANGE)).toEqual(CHANGE);
  });

  it("refuses a session id that is not a UUID and a field it does not name", () => {
    expect(
      sessionTitleChangeSchema.safeParse({ ...CHANGE, sessionId: "s1" })
        .success,
    ).toBe(false);
    expect(
      sessionTitleChangeSchema.safeParse({ ...CHANGE, from: "Fix" }).success,
    ).toBe(false);
  });
});

describe("agentInstructionSchema", () => {
  it("carries the text, line breaks kept, with its line count", () => {
    const instruction = {
      text: "You are running inside Verdikt.\n\n- One rule.",
      lines: 3,
    };

    expect(agentInstructionSchema.parse(instruction)).toEqual(instruction);
  });

  it("refuses a missing text, a missing or negative line count and a field it does not name", () => {
    expect(agentInstructionSchema.safeParse({ lines: 1 }).success).toBe(false);
    expect(agentInstructionSchema.safeParse({ text: "Hi" }).success).toBe(
      false,
    );
    expect(
      agentInstructionSchema.safeParse({ text: "Hi", lines: -1 }).success,
    ).toBe(false);
    expect(
      agentInstructionSchema.safeParse({ text: "Hi", lines: 1, readOnly: true })
        .success,
    ).toBe(false);
  });
});

describe("sessionScreenSchema", () => {
  it("carries the last screen of a session, escape sequences kept, or nothing", () => {
    const kept = { screen: "\u001b[1mDone.\u001b[0m\r\n$ " };

    expect(sessionScreenSchema.parse(kept)).toEqual(kept);
    expect(sessionScreenSchema.parse(null)).toBeNull();
  });

  it("refuses a missing screen and a field it does not name", () => {
    expect(sessionScreenSchema.safeParse({}).success).toBe(false);
    expect(
      sessionScreenSchema.safeParse({ screen: "", cursor: 0 }).success,
    ).toBe(false);
  });

  it("is asked for a session by its uuid", () => {
    expect(
      sessionScreenInputSchema.safeParse({ sessionId: "s1" }).success,
    ).toBe(false);
  });
});
