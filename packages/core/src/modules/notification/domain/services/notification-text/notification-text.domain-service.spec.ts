import {
  REPLY_WITHOUT_MESSAGE,
  NOTIFICATION_BODY_LIMIT,
  NotificationTextDomainService,
} from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const RUN = "0190a3c2-7b1e-7c00-d000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const THREAD = "0190a3c2-7b1e-7c00-a000-000000000001";
const COMMENT = "0190a3c2-7b1e-7c00-b000-000000000001";
const ORG = "0190a3c2-7b1e-7c00-c000-000000000001";

const texts = new NotificationTextDomainService();

function finished(
  lastMessage: string | null,
  names: { task: string; session: string } = {
    task: "Auth rework",
    session: "Fix the login",
  },
) {
  return texts.replyFinished({
    id: "reply-finished:1",
    taskId: TASK,
    sessionId: SESSION,
    ...names,
    lastMessage,
    variant: null,
    sound: true,
  });
}

function bodyOf(lastMessage: string): string {
  return finished(lastMessage).body;
}

describe("NotificationTextDomainService", () => {
  it("names the session in the title and says it finished under it, in its task, with its last message, and opens that exact session", () => {
    expect(finished("The limiter is in place.\n\nTests pass.")).toEqual({
      id: "reply-finished:1",
      kind: "reply-finished",
      title: "Fix the login",
      subtitle: "Finished · in Auth rework",
      body: "The limiter is in place. Tests pass.",
      target: { kind: "session", taskId: TASK, sessionId: SESSION },
      sound: true,
    });
  });

  it.each([
    ["the same name", "Fix the login"],
    [
      "the same name in another case and with spaces around",
      "  fix THE login ",
    ],
    ["no title", ""],
  ])("leaves the task out when it has %s as the session", (_case, task) => {
    expect(finished("Done.", { task, session: "Fix the login" }).subtitle).toBe(
      "Finished",
    );
  });

  it("never cuts what happens, whatever the length of the session's title", () => {
    const session = "Migrate the session store to the new SQLite schema first";

    const shown = finished("Done.", { task: "Auth rework", session });

    expect(shown.title).toBe(session);
    expect(shown.subtitle).toBe("Finished · in Auth rework");
  });

  it.each([null, "", "  \n "])(
    "says the agent finished its reply without a message when its last message is %j",
    (lastMessage) => {
      expect(finished(lastMessage).body).toBe(REPLY_WITHOUT_MESSAGE);
    },
  );

  describe("shows the agent's Markdown as plain text", () => {
    it.each([
      {
        case: "bold and italic, their text kept",
        markdown: "I fixed the **redirect** and *one* __more__ _thing_.",
        plain: "I fixed the redirect and one more thing.",
      },
      {
        case: "backticks, their text kept",
        markdown: "Run `pnpm test` in `src/auth`.",
        plain: "Run pnpm test in src/auth.",
      },
      {
        case: "struck text, kept",
        markdown: "It was ~~broken~~ fine.",
        plain: "It was broken fine.",
      },
      {
        case: "a link, its label kept",
        markdown: "See [the migration notes](docs/migration.md) for details.",
        plain: "See the migration notes for details.",
      },
      {
        case: "an image, its alt text kept",
        markdown: "Look: ![the chart](chart.png)",
        plain: "Look: the chart",
      },
      {
        case: "headings",
        markdown: "## Summary\nAll good.",
        plain: "Summary All good.",
      },
      {
        case: "quote marks",
        markdown: "> It works.\n> Really.",
        plain: "It works. Really.",
      },
      {
        case: "list items, as bullets",
        markdown:
          "Changes:\n- moved the check into `useSession`\n- added **two** tests",
        plain: "Changes: • moved the check into useSession • added two tests",
      },
      {
        case: "numbered and starred items, as bullets",
        markdown: "1. first\n2) second\n* third\n+ fourth",
        plain: "• first • second • third • fourth",
      },
      {
        case: "a fenced code block, as [code]",
        markdown:
          "Done. Run:\n```sql\nALTER TABLE sessions ADD COLUMN x;\n```\nThen restart.",
        plain: "Done. Run: [code] Then restart.",
      },
      {
        case: "a code block never closed, as [code]",
        markdown: "Done:\n~~~\nlet x = 1;",
        plain: "Done: [code]",
      },
      {
        case: "an underscore inside a word, kept",
        markdown: "Set snake_case_name and 2*3*4.",
        plain: "Set snake_case_name and 2*3*4.",
      },
      {
        case: "a bare URL, kept",
        markdown: "Open https://example.com/a_b_c now.",
        plain: "Open https://example.com/a_b_c now.",
      },
    ])("removes $case", ({ markdown, plain }) => {
      expect(bodyOf(markdown)).toBe(plain);
    });
  });

  it("cuts a long message on a word near the limit and marks the cut", () => {
    const body = bodyOf(`${"word ".repeat(60)}end`);

    expect(body.length).toBeLessThanOrEqual(NOTIFICATION_BODY_LIMIT);
    expect(body.length).toBeGreaterThan(NOTIFICATION_BODY_LIMIT - 10);
    expect(body).toMatch(/ word…$/u);
  });

  it("cuts a long word that leaves no space to cut on", () => {
    const body = bodyOf("x".repeat(400));

    expect(body).toBe(`${"x".repeat(NOTIFICATION_BODY_LIMIT - 1)}…`);
  });

  it("names the session, says it needs a permission or has a question, and shows what it asks", () => {
    const asked = (ask: "permission" | "answer", request: string) =>
      texts.inputNeeded({
        id: "needs-you:1",
        taskId: TASK,
        sessionId: SESSION,
        task: "Fix the login",
        session: "Fix the login",
        variant: null,
        ask,
        request,
        sound: true,
      });

    expect(asked("permission", "Bash: pnpm test --filter auth")).toEqual({
      id: "needs-you:1",
      kind: "needs-you",
      title: "Fix the login",
      subtitle: "Needs your permission",
      body: "Bash: pnpm test --filter auth",
      target: { kind: "session", taskId: TASK, sessionId: SESSION },
      sound: true,
    });
    expect(
      asked("answer", "Which database should the **session store** use?"),
    ).toMatchObject({
      subtitle: "Has a question",
      body: "Which database should the session store use?",
    });
  });

  it("shows the tool's input of a permission as it is, never as Markdown", () => {
    expect(
      texts.inputNeeded({
        id: "needs-you:1",
        taskId: TASK,
        sessionId: SESSION,
        task: "",
        session: "Fix the login",
        variant: null,
        ask: "permission",
        request: "Bash: ls src/*/index.ts lib/*/x_y_ `a`",
        sound: true,
      }).body,
    ).toBe("Bash: ls src/*/index.ts lib/*/x_y_ `a`");
  });

  it("adds the task under a session that needs the user when they differ", () => {
    expect(
      texts.inputNeeded({
        id: "needs-you:1",
        taskId: TASK,
        sessionId: SESSION,
        task: "Auth rework",
        session: "Fix the login",
        variant: null,
        ask: "permission",
        request: "Bash: pnpm test",
        sound: true,
      }).subtitle,
    ).toBe("Needs your permission · in Auth rework");
  });

  it("names the flow of a suspended step, says what it waits for, in which task, and opens that step", () => {
    const suspended = (waitsFor: "answer" | "approval", text: string) =>
      texts.stepSuspended({
        taskId: TASK,
        runId: RUN,
        seq: 2,
        task: "Fix the login",
        flow: "ship",
        trail: [],
        waitsFor,
        text,
        sound: true,
      });

    expect(suspended("answer", "Merge **now**?")).toEqual({
      id: `needs-you:${RUN}:2`,
      kind: "needs-you",
      title: "/ship",
      subtitle: "Has a question · in Fix the login",
      body: "Merge now?",
      target: { kind: "step", taskId: TASK, runId: RUN, seq: 2 },
      sound: true,
    });
    expect(suspended("approval", "./scripts/deploy.sh **x**")).toMatchObject({
      subtitle: "Needs your approval · in Fix the login",
      body: "./scripts/deploy.sh **x**",
    });
  });

  it("names a step of a child run by its trail, from the variant or the flow step that started it", () => {
    expect(
      texts.stepSuspended({
        taskId: TASK,
        runId: RUN,
        seq: 1,
        task: "Fix the login",
        flow: "ship-careful",
        trail: ["careful", "review"],
        waitsFor: "answer",
        text: "Apply the migration to dev.db?",
        sound: true,
      }),
    ).toMatchObject({
      title: "careful › review",
      subtitle: "Has a question · in Fix the login",
    });
  });

  it("says which variant of a flow reached its budget, in which task, and opens that variant", () => {
    expect(
      texts.budgetReached({
        taskId: TASK,
        runId: RUN,
        seq: 4,
        task: "Fix the login",
        flow: "ship",
        trail: [],
        label: "careful",
        sound: false,
      }),
    ).toEqual({
      id: `budget:${RUN}:4`,
      kind: "needs-you",
      title: "/ship",
      subtitle: "Budget reached · careful · in Fix the login",
      body: "This variant stopped at its budget. The run went on.",
      target: { kind: "step", taskId: TASK, runId: RUN, seq: 4 },
      sound: false,
    });
  });

  it("says who commented or replied on which document, in which task, and opens the thread", () => {
    const written = (isReply: boolean, task = "Fix the login") =>
      texts.comment({
        commentId: COMMENT,
        threadId: THREAD,
        orgId: ORG,
        taskId: TASK,
        memberTask: true,
        path: "docs/plan.md",
        task,
        author: "Alex",
        isReply,
        body: "Can we keep `useSession` **pure**? See [this](https://example.com).",
        sound: true,
      });

    expect(written(true)).toEqual({
      id: `comment:${COMMENT}`,
      kind: "comment",
      title: "Alex replied on plan.md",
      subtitle: "in Fix the login",
      body: "Can we keep useSession pure? See this.",
      target: {
        kind: "thread",
        orgId: ORG,
        taskId: TASK,
        memberTask: true,
        path: "docs/plan.md",
        threadId: THREAD,
      },
      sound: true,
    });
    expect(written(false).title).toBe("Alex commented on plan.md");
    expect(written(false, "").subtitle).toBe("");
  });

  it.each([
    {
      deadline: "they reach it in 1 day",
      body: "At this pace, they reach it in 1 day. Past it, the oldest are deleted.",
    },
    { deadline: null, body: "Past it, the oldest are deleted." },
  ])(
    "says what runs out of storage, with the deadline $deadline",
    ({ deadline, body }) => {
      const since = "2026-12-01T09:00:00.000Z";

      expect(
        texts.storage({
          orgId: ORG,
          organisation: "Acme",
          subject: "comments",
          title: "Comments are at 85% of their limit",
          deadline,
          consequence: "Past it, the oldest are deleted.",
          since,
          sound: true,
        }),
      ).toEqual({
        id: `storage:${ORG}:comments:${since}`,
        kind: "storage",
        title: "Comments are at 85% of their limit",
        subtitle: "Acme",
        body,
        target: { kind: "storage", orgId: ORG },
        sound: true,
      });
    },
  );
});
