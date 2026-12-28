import { expect, it } from "vitest";

import {
  formatNotSent,
  formatUnsentReturns,
  repliesInside,
  unsentMark,
  unsentSubject,
  unsentExcerpt,
  unsentHeading,
  unsentHeadingInTask,
  notSentSaid,
  notSentTitle,
  waitingSaid,
  unsentLine,
} from "~/lib/unsent-item";

const COMMENT = {
  kind: "comment",
  title: "Per key?",
  path: ".verdikt/tasks/x/plan.md",
  taskTitle: "Limit the rate",
  deleted: false,
} as const;

it.each([
  [COMMENT, "Comment on plan.md"],
  [{ ...COMMENT, path: null }, "Comment"],
  [{ ...COMMENT, deleted: true }, "Deletion of a comment on plan.md"],
  [{ ...COMMENT, kind: "resolution" } as const, "Resolved thread on plan.md"],
  [{ ...COMMENT, kind: "document", title: "plan.md" } as const, "plan.md"],
  [
    {
      ...COMMENT,
      kind: "task",
      title: "Limit the rate",
      deleted: true,
    } as const,
    "Deletion of “Limit the rate”",
  ],
  [
    { ...COMMENT, kind: "task", title: "", deleted: true } as const,
    "Deletion of a task",
  ],
  [
    { ...COMMENT, kind: "activity", title: "" } as const,
    "Activity of the task",
  ],
  [
    { ...COMMENT, kind: "label", title: "client=Acme" } as const,
    "Labels of the task",
  ],
  [
    { ...COMMENT, kind: "label-name", title: "client=Acme" } as const,
    "Name of a label",
  ],
  [
    {
      ...COMMENT,
      kind: "label-name",
      title: "client=Acme",
      deleted: true,
    } as const,
    "Deletion of the name of client=Acme",
  ],
  [
    { ...COMMENT, kind: "automation", title: "Nightly triage" } as const,
    "Nightly triage",
  ],
  [
    { ...COMMENT, kind: "automation", title: "", deleted: true } as const,
    "Deletion of an automation",
  ],
])("names %o", (item, heading) => {
  expect(unsentHeading(item)).toBe(heading);
});

it("quotes what was written, and nothing of a deletion", () => {
  expect(unsentExcerpt(COMMENT)).toBe("Per key?");
  expect(unsentExcerpt({ ...COMMENT, deleted: true })).toBeNull();
  expect(unsentLine({ ...COMMENT, title: "" })).toBe("Comment on plan.md");
});

it("counts the replies that wait with a thread, without its first comment", () => {
  expect(repliesInside({ kind: "thread", inside: 1 })).toBeNull();
  expect(repliesInside({ kind: "thread", inside: 2 })).toBe(
    "1 reply waits with it",
  );
  expect(repliesInside({ kind: "thread", inside: 3 })).toBe(
    "2 replies wait with it",
  );
});

it("stops counting at 99", () => {
  expect(formatNotSent(99)).toBe("99 not sent");
  expect(formatNotSent(100)).toBe("99+ not sent");
});

it("says what comes back to Personal", () => {
  expect(formatUnsentReturns(1)).toBe(
    "1 change is not on the server yet. It comes back to Personal too.",
  );
});

it("says the replies of a thread wait with it", () => {
  const thread = { kind: "thread", inside: 3 } as const;

  expect(unsentMark(thread)).toBe("Thread not sent");
  expect(unsentSubject(thread)).toBe(
    "Your team has not received this thread or its 2 replies",
  );
  expect(unsentMark({ ...thread, inside: 1 })).toBe("Not sent");
  expect(unsentSubject({ kind: "comment", inside: 0 })).toBe(
    "Your team has not received this",
  );
});

it("names the task by itself under its own title, and still by its title once deleted", () => {
  const task = { ...COMMENT, kind: "task", title: "Limit the rate" } as const;

  expect(unsentHeadingInTask(task)).toBe("The task itself");
  expect(unsentHeadingInTask({ ...task, deleted: true })).toBe(
    "Deletion of “Limit the rate”",
  );
  expect(unsentHeadingInTask(COMMENT)).toBe("Comment on plan.md");
});

it.each([
  [{}, "Not sent", null, "2 changes have not reached your team."],
  [
    { waiting: 5 },
    "Not sent",
    "5 more changes wait on this device.",
    "2 changes have not reached your team. 5 more changes wait on this device.",
  ],
  [
    { trouble: true, waiting: 10 },
    "The server has trouble saving",
    "10 more changes wait on this device. Verdikt keeps trying, and still receives your team’s work.",
    "2 changes have not reached your team. 10 more changes wait on this device. Verdikt keeps trying, and still receives your team’s work.",
  ],
  [
    { trouble: true, offline: true, count: 0, waiting: 1 },
    "Not sent",
    "1 change waits on this device until the server is back.",
    "1 change waits on this device until the server is back.",
  ],
  [
    { offline: true },
    "Not sent",
    null,
    "2 changes have not reached your team.",
  ],
])("sums up %o", (state, title, waits, said) => {
  const notSent = {
    count: 2,
    waiting: 0,
    trouble: false,
    offline: false,
    ...state,
  };

  expect(notSentTitle(notSent)).toBe(title);
  expect(waitingSaid(notSent)).toBe(waits);
  expect(notSentSaid(notSent)).toBe(said);
});
