export const PERSONAL_PLACE = "Personal";

export interface WrittenFlow {
  name: string;
  level: "project" | "personal";
  purpose: "new" | "change";
  dir: string;
  file: string;
  shown: string;
  scripts: readonly string[];
  skills: readonly string[];
  copy: {
    file: string;
    shown: string;
    dir: string;
    scripts: readonly string[];
  } | null;
}

export interface FlowConversationText {
  target: WrittenFlow;
  request: string;
  branch: string | null;
  format: string;
}

export function flowConversationTitle(
  { name, purpose }: Pick<WrittenFlow, "name" | "purpose">,
  request: string,
): string {
  return `${purpose === "new" ? "New" : "Change"} /${name}: ${request}`;
}

function listed(names: readonly string[]): string {
  return names.length === 0 ? "none yet" : names.join(", ");
}

function copyLines(copy: WrittenFlow["copy"]): string[] {
  if (copy === null) {
    return [];
  }
  const scripts =
    copy.scripts.length === 0
      ? "It runs no script."
      : `Copy the scripts it runs too, from ${copy.dir}: ${copy.scripts.join(", ")}.`;
  return [
    `Start from a copy of the flow ${copy.shown} (${copy.file}).`,
    scripts,
    "",
  ];
}

function fileLines({ purpose, file, shown, scripts }: WrittenFlow): string[] {
  return purpose === "new"
    ? [`Write it in ${shown}, at ${file}.`]
    : [
        `Its file is ${shown}, at ${file}.`,
        `The scripts it runs: ${listed(scripts)}.`,
      ];
}

function placeLines(
  { level, dir }: WrittenFlow,
  branch: string | null,
): string[] {
  if (level === "personal") {
    return [
      `You are in ${dir}, the user's own folder, which every repository`,
      "shares. Write only the flow and its scripts there.",
    ];
  }
  const on = branch === null ? "a detached HEAD" : `the branch ${branch}`;
  return [
    `You are in ${dir}, on ${on}: the user's own checkout. Write only the`,
    "flow and its scripts. Commit and push nothing: the user tries the flow,",
    "then shares it.",
  ];
}

function written(
  text: FlowConversationText,
  { copy, place }: { copy: readonly string[]; place: readonly string[] },
): string {
  const { target, request, format } = text;
  const doing =
    target.purpose === "new"
      ? "writing a new Verdikt flow,"
      : "changing the Verdikt flow";
  return [
    `You are ${doing} /${target.name}. The user asked:`,
    "",
    ...request.split("\n").map((line) => `> ${line}`),
    "",
    ...fileLines(target),
    ...copy,
    ...place,
    "",
    `Skills a step can name here: ${listed(target.skills)}. When none does what`,
    "a step needs, use a script, or tell the user which skill is missing.",
    "",
    "The user watches the flow's graph follow the file: save it after each",
    "step you write, so it always parses.",
    "",
    format,
    "",
    "# Before you finish",
    "",
    `Run \`"$VERDIKT_COMMAND" flow check ${target.name}\`. It reads the file as`,
    "Verdikt does and names the first problem with its line. Fix it and run it",
    "again, until it passes. Only then say you are done, in one or two sentences.",
  ].join("\n");
}

export function flowConversationPrompt(text: FlowConversationText): string {
  return written(text, {
    copy: copyLines(text.target.copy),
    place: placeLines(text.target, text.branch),
  });
}

export function flowConversationAddition(
  purpose: WrittenFlow["purpose"],
  format: string,
): string {
  const target: WrittenFlow = {
    name: "{flow}",
    level: "project",
    purpose,
    dir: "{checkout}",
    file: "{flow_file}",
    shown: "{place}",
    scripts: ["{scripts}"],
    skills: ["{skills}"],
    copy: null,
  };
  return written(
    { target, request: "{request}", branch: "{branch}", format },
    {
      copy:
        purpose === "new"
          ? [
              "{only when the flow starts from a copy}",
              ...copyLines({
                file: "{copied_file}",
                shown: "{copied_flow}",
                dir: "{copied_folder}",
                scripts: ["{copied_scripts}"],
              }),
            ]
          : [],
      place: [
        "{for a flow of a repository}",
        ...placeLines(target, "{branch}"),
        "{for a personal flow}",
        ...placeLines(
          { ...target, level: "personal", dir: "~/.verdikt" },
          null,
        ),
      ],
    },
  );
}
