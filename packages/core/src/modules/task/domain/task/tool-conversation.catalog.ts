import { posix } from "node:path";

export interface WrittenTool {
  name: string;
  level: "project" | "personal";
  purpose: "new" | "change";
  dir: string;
  file: string;
  shown: string;
  others: readonly string[];
}

export interface ToolConversationText {
  target: WrittenTool;
  request: string;
  branch: string | null;
  guide: string;
}

const MOST_LISTED = 40;

const HEADER_EXAMPLE = `# Find a client by its name.
#
# inputs:
#   name: { type: text, required: true, description: The name of the company }
#   status: { type: choice, options: [active, closed], default: active }
#   limit: { type: number, min: 1, max: 50 }
# outputs: [count, id]
# secrets: [CLIENTS_API_KEY]
# timeout: 2m`;

export function toolConversationTitle(
  { name, purpose }: Pick<WrittenTool, "name" | "purpose">,
  request: string,
): string {
  return `${purpose === "new" ? "New tool" : "Change"} ${name}: ${request}`;
}

function folderOf(name: string): string {
  return posix.dirname(name);
}

function listed(names: readonly string[]): string {
  const left = names.length - MOST_LISTED;
  return left > 0
    ? `${names.slice(0, MOST_LISTED).join(", ")} and ${String(left)} more`
    : names.join(", ");
}

function otherLines({ name, others }: WrittenTool): string[] {
  if (others.length === 0) {
    return ["There is no other tool here yet."];
  }
  const near = others.filter((other) => folderOf(other) === folderOf(name));
  const far = others.filter((other) => folderOf(other) !== folderOf(name));
  return [
    ...(near.length === 0 ? [] : [`The tools of its folder: ${listed(near)}.`]),
    ...(far.length === 0 ? [] : [`The other tools here: ${listed(far)}.`]),
  ];
}

function fileLine({ purpose, file, shown }: WrittenTool): string {
  return purpose === "new"
    ? `Write it in ${shown}, at ${file}, with the extension of its language: .py, .ts, .js, .mjs, .sh or .rb.`
    : `Its script is ${shown}, at ${file}.`;
}

function placeLines(
  { level, dir }: Pick<WrittenTool, "level" | "dir">,
  branch: string | null,
): string[] {
  if (level === "personal") {
    return [
      `You are in ${dir}, the user's own folder, which every repository`,
      "shares. Write only the tool and its _ files there.",
    ];
  }
  const on = branch === null ? "a detached HEAD" : `the branch ${branch}`;
  return [
    `You are in ${dir}, on ${on}: the user's own checkout. Write only the`,
    "tool and its _ files. Commit and push nothing: the user tries the tool,",
    "then shares it.",
  ];
}

function written(
  { target, request, guide }: ToolConversationText,
  { others, place }: { others: readonly string[]; place: readonly string[] },
): string {
  const doing =
    target.purpose === "new"
      ? "writing a new Verdikt tool,"
      : "changing the Verdikt tool";
  return [
    `You are ${doing} ${target.name}. The user asked:`,
    "",
    ...request.split("\n").map((line) => `> ${line}`),
    "",
    fileLine(target),
    ...others,
    ...place,
    "",
    "The user sees the tool beside this conversation and runs it there, with",
    "keys you never see: do not ask for one.",
    "",
    guide,
    "",
    "The comment at the top is YAML after its first sentence, as here:",
    "",
    HEADER_EXAMPLE,
    "",
    "When the tool is ready, say so in one or two sentences.",
  ].join("\n");
}

export function toolConversationPrompt(text: ToolConversationText): string {
  return written(text, {
    others: otherLines(text.target),
    place: placeLines(text.target, text.branch),
  });
}

export function toolConversationAddition(
  purpose: WrittenTool["purpose"],
  guide: string,
): string {
  const target: WrittenTool = {
    name: "{tool}",
    level: "project",
    purpose,
    dir: "{checkout}",
    file: "{tool_file}",
    shown: "{place}",
    others: [],
  };
  return written(
    { target, request: "{request}", branch: "{branch}", guide },
    {
      others: ["{the tools already there}"],
      place: [
        "{for a tool of a repository}",
        ...placeLines(target, "{branch}"),
        "{for a personal tool}",
        ...placeLines({ level: "personal", dir: "~/.verdikt" }, null),
      ],
    },
  );
}
