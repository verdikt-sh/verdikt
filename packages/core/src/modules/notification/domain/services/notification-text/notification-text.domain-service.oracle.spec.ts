import type { Notification } from "@repo/core/modules/notification/domain/notification/notification.types";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Line {
  markdown: string;
  plain: string;
}

type From = "comment" | "permission" | "question" | "reply" | "reply comment";

interface Start {
  from: From;
  task: string;
}

interface History extends Start {
  lines: readonly Line[];
}

const SESSION = " Fix the login ";
const LIMIT = 180;
const NEAR = 40;
const HEAVY = "🙂";

const EVERY_LINE: Line[] = [
  { markdown: "", plain: "" },
  { markdown: "It works.", plain: "It works." },
  { markdown: "a **bold** and __more__", plain: "a bold and more" },
  { markdown: "an *odd* _thing_", plain: "an odd thing" },
  { markdown: "***both***", plain: "both" },
  { markdown: "~~gone~~ kept", plain: "gone kept" },
  { markdown: "`a_b_c` and `**`", plain: "a_b_c and **" },
  { markdown: "``a_b_c``", plain: "a_b_c" },
  { markdown: "[the notes](docs/a_b_c.md)", plain: "the notes" },
  { markdown: "![the chart](chart.png)", plain: "the chart" },
  { markdown: "<https://acme.dev/a_b_c>", plain: "https://acme.dev/a_b_c" },
  { markdown: "2 * 3 * 4, a_b_c", plain: "2 * 3 * 4, a_b_c" },
  { markdown: "## The **end**", plain: "The end" },
  { markdown: "#170 is fixed", plain: "#170 is fixed" },
  { markdown: "> quoted", plain: "quoted" },
  { markdown: "- one `x`", plain: "• one x" },
  { markdown: "  * nested", plain: "• nested" },
  { markdown: "12. two", plain: "• two" },
  { markdown: "```ts\nconst a = 1;\n```", plain: "[code]" },
  { markdown: "~~~\n# a\n\n- b\n~~~", plain: "[code]" },
  { markdown: "````md\n```ts\na\n```\n````", plain: "[code]" },
  { markdown: "~~~\n```\n~~~", plain: "[code]" },
  { markdown: "1. ```sh\n   ls\n   ```", plain: "• [code]" },
  { markdown: "> ```\n> ls\n> ```", plain: "[code]" },
  { markdown: "```ls``` ran", plain: "ls ran" },
  { markdown: "**Fixed `**foo`**", plain: "Fixed **foo" },
  { markdown: "[`a[0]`](a_(b))", plain: "a[0]" },
  { markdown: "A__B__C", plain: "A__B__C" },
  { markdown: "wide   gap\t\there", plain: "wide gap here" },
  { markdown: "word ".repeat(12), plain: "word ".repeat(12).trim() },
  { markdown: "x".repeat(139), plain: "x".repeat(139) },
  { markdown: "y".repeat(140), plain: "y".repeat(140) },
  { markdown: "z".repeat(179), plain: "z".repeat(179) },
  { markdown: "w".repeat(180), plain: "w".repeat(180) },
  { markdown: HEAVY.repeat(100), plain: HEAVY.repeat(100) },
];

const TASKS = ["", "   ", SESSION, "  fix THE login ", " Auth rework "];

const FROM: From[] = [
  "reply",
  "question",
  "permission",
  "comment",
  "reply comment",
];

const HAPPENS: Record<"permission" | "question" | "reply", string> = {
  reply: "Finished",
  question: "Has a question",
  permission: "Needs your permission",
};

function isComment(from: From): from is "comment" | "reply comment" {
  return from === "comment" || from === "reply comment";
}

function textOf({ lines }: History): string {
  return lines.map(({ markdown }) => markdown).join("\n");
}

function shownOf(history: History): string {
  const { from, lines } = history;
  return from === "permission"
    ? textOf(history).split(/\s+/u).filter(Boolean).join(" ")
    : lines
        .map(({ plain }) => plain)
        .filter((plain) => plain !== "")
        .join(" ");
}

function cut(shown: string): string {
  if (shown.length <= LIMIT) return shown;
  let words = "";
  for (const word of shown.split(" ")) {
    const longer = words === "" ? word : `${words} ${word}`;
    if (longer.length >= LIMIT) break;
    words = longer;
  }
  if (words.length >= LIMIT - NEAR) return `${words}…`;
  let characters = "";
  for (const character of shown) {
    if (characters.length + character.length >= LIMIT) break;
    characters += character;
  }
  return `${characters.trimEnd()}…`;
}

function headOf({ from, task }: Start): { title: string; subtitle: string } {
  const named = task.trim();
  const inTask = named === "" ? "" : `in ${named}`;
  if (isComment(from)) {
    const verb = from === "comment" ? "commented" : "replied";
    return { title: `Alex ${verb} on plan.md`, subtitle: inTask };
  }
  const isNamed =
    named !== "" && named.toLowerCase() !== SESSION.trim().toLowerCase();
  return {
    title: SESSION,
    subtitle: isNamed ? `${HAPPENS[from]} · ${inTask}` : HAPPENS[from],
  };
}

function model(history: History): Observation[] {
  const body = cut(shownOf(history));
  return [
    { checkpoint: "head", value: headOf(history) },
    ...(body === ""
      ? isComment(history.from)
        ? []
        : [{ checkpoint: "without a body", value: "a sentence" }]
      : [{ checkpoint: "body", value: body }]),
    {
      checkpoint: "target",
      value: isComment(history.from)
        ? {
            kind: "thread",
            orgId: "organisation",
            taskId: "task",
            memberTask: true,
            path: "docs/plan.md",
            threadId: "thread",
          }
        : { kind: "session", taskId: "task", sessionId: "session" },
    },
  ];
}

const texts = new NotificationTextDomainService();

function notificationOf(history: History): Notification {
  const { from, task } = history;
  const common = { taskId: "task", task, sound: true };
  const session = {
    ...common,
    id: "one",
    sessionId: "session",
    session: SESSION,
    variant: null,
  };
  switch (from) {
    case "reply":
      return texts.replyFinished({ ...session, lastMessage: textOf(history) });
    case "question":
    case "permission":
      return texts.inputNeeded({
        ...session,
        ask: from === "question" ? "answer" : "permission",
        request: textOf(history),
      });
    case "comment":
    case "reply comment":
      break;
  }
  return texts.comment({
    ...common,
    commentId: "comment",
    threadId: "thread",
    orgId: "organisation",
    memberTask: true,
    path: "docs/plan.md",
    author: "Alex",
    isReply: from === "reply comment",
    body: textOf(history),
  });
}

type Changed = (shown: Notification, history: History) => Notification;

function driverWith(changed: Changed): Driver<History> {
  return (history, observe) => {
    const { title, subtitle, body, target } = changed(
      notificationOf(history),
      history,
    );
    observe("head", { title, subtitle });
    if (shownOf(history) !== "") observe("body", body);
    else if (!isComment(history.from)) {
      observe("without a body", body === "" ? "nothing" : "a sentence");
    }
    observe("target", target);
  };
}

function flat(text: string): string {
  return text.replaceAll(/\s+/gu, " ").trim();
}

const ORACLE: Oracle<History> = {
  name: "notification text",
  owns: [
    "packages/core/src/modules/notification/domain/services/notification-text/notification-text.domain-service.ts",
  ],
  laws: [
    {
      id: "says-who-then-what",
      statement:
        "a session's notification is titled by the session and says what happens under it, with the task only when its name differs, trimmed and whatever the case; a comment's says who wrote on which document, in its task",
      authority:
        'issue #170: "Title: the session. Subtitle: what happens", "The task shows only when it differs from the session (compared trimmed, ignoring case)", "For a comment: `in <task>` under `Alex commented on plan.md`"; notification GLOSSARY: "for a session, the title is the session, the subtitle says what happens"',
    },
    {
      id: "a-plain-body-cut-on-a-word",
      statement:
        "the body is the text without its Markdown marks, a list item as a bullet and a code block as [code], cut near 180 characters on a word that ends in the last 40, else through the word but never through a character; what a permission asks stays as written",
      authority:
        'issue #170: "emphasis and backticks removed with their text kept, a link keeps its label, headings and quote marks dropped, list items become `• a • b`, a fenced code block becomes `[code]`", "cut on a word near 180 characters"; notification-text.spec "cuts on the last word that ends in the last 40 characters, and cuts through an older one", "never cuts through a character written as a surrogate pair", "shows the tool\'s input of a permission as it is, never as Markdown"',
    },
    {
      id: "a-session-never-says-nothing",
      statement: "the body of a session's notification is never empty",
      authority:
        'notification GLOSSARY: "the body is plain text cut on a word near 180 characters, never empty"; issue #170: "Never an empty body"',
    },
    {
      id: "opens-what-it-names",
      statement:
        "a click opens the session, or the thread of the document in its task",
      authority:
        'notification GLOSSARY "Notification target": "The session, the comment thread of a document, or the storage of an organisation, a click on a **Notification** opens"',
    },
  ],
  limits:
    "Marks closed on their own line, and a code block closed in the list item or the quote that opened it. An empty comment is a question. The storage text is the spec's.",
  checkpoints: {
    head: "says-who-then-what",
    body: "a-plain-body-cut-on-a-word",
    "without a body": "a-session-never-says-nothing",
    target: "opens-what-it-names",
  },
  histories: fc.record({
    from: fc.constantFrom(...FROM),
    task: fc.constantFrom(...TASKS),
    lines: fc.array(fc.constantFrom(...EVERY_LINE), { maxLength: 8 }),
  }),
  constructed: {
    "every line of a reply short enough to show whole": {
      from: "reply",
      task: "",
      lines: EVERY_LINE.filter(({ plain }) => plain.length < 12),
    },
    "a reply of long lines": {
      from: "reply",
      task: SESSION,
      lines: EVERY_LINE.filter(({ plain }) => plain.length > NEAR),
    },
  },
  model,
  driver: driverWith((shown) => shown),
  reach: {
    states: [...FROM, "whole", "cut on a word", "cut in a word", "empty"],
    classify: (history) => {
      const shown = shownOf(history);
      const kept = cut(shown).replace(/…$/u, "");
      if (shown === "") return [history.from, "empty"];
      if (shown.length <= LIMIT) return [history.from, "whole"];
      return [
        history.from,
        shown[kept.length] === " " ? "cut on a word" : "cut in a word",
      ];
    },
  },
  calibrations: [
    {
      name: "the Markdown shown as it is",
      laws: ["a-plain-body-cut-on-a-word"],
      driver: driverWith((shown, history) => ({
        ...shown,
        body: shownOf(history) === "" ? shown.body : cut(flat(textOf(history))),
      })),
    },
    {
      name: "a session that says nothing",
      laws: ["a-session-never-says-nothing"],
      driver: driverWith((shown, history) => ({
        ...shown,
        body: shownOf(history) === "" ? "" : shown.body,
      })),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, Start, Line>(ORACLE, {
  starts: Object.fromEntries(
    FROM.flatMap((from) =>
      TASKS.map((task) => [JSON.stringify({ from, task }), { from, task }]),
    ),
  ),
  actions: Object.fromEntries(
    EVERY_LINE.map((line) => [JSON.stringify(line.markdown), line]),
  ),
  history: ({ start, actions }) => ({ ...start, lines: actions }),
  admissible: null,
  state: null,
});
