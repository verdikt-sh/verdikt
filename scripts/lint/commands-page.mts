export type PageCommand = {
  noun: string;
  command: string;
  help: string;
  effect: string;
  examples: readonly string[];
  undo: string | null;
  options: readonly (readonly [string, string])[];
};

type PageScreen = { name: string; because: string };

export type CommandsPage = {
  groups: readonly (readonly string[])[];
  commands: readonly PageCommand[];
  screens: readonly PageScreen[];
};

const INTRO = `# Commands

<!-- Written by \`pnpm commands:write\` from the cards in packages/sdk/src/*.commands.ts. Do not edit it by hand. -->

Everything the app does can be done with the \`verdikt\` command: by you in a terminal, by an agent in its session, by a script in a flow. This page lists every command. \`verdikt help\` says the same, step by step, and \`verdikt help "answer a comment"\` finds a command by what you want.

## Install it

Settings › General › Command line installs \`verdikt\` for your terminal, and removes it. In a session of Verdikt it is already there. It speaks to the app, so the app must be open: \`verdikt app open\` starts it. \`verdikt completion zsh\` prints the completion of your shell.

## How it answers

- **Name things as you like**: by the end of their id, as the lists print it, or by their title.
- **In a session**, a command is about the session's own task unless you name another one.
- **Reads** changes nothing. **Acts** does it at once, and says how to undo it when it can be undone. **Asks first** deletes something, cannot be undone or gives more rights: an agent's command puts one question to you in the app and waits for your answer. Yours asks y/N in the terminal only for what cannot be undone, or takes \`--yes\` in a script; the rest it does at once, since you are the one who typed it: \`verdikt flow trust\` prints the scripts and trusts them, and \`--dry-run\` only prints them.
- \`--json\` prints data instead of text, on every command: errors and notes too, one JSON object per line.
- **A long text** can come from the standard input: write \`-\` in its place.
- A secret is typed apart or read from the standard input, and is never printed.

| Exit code | Meaning                                        |
| --------- | ---------------------------------------------- |
| 0         | Done                                           |
| 1         | Refused, or it failed: the message says why    |
| 2         | The words are wrong: the message says how      |
| 3         | It waits for the answer of a person            |
| 4         | Verdikt is not open, or it closed meanwhile    |
| 5         | Still working when \`--timeout\` ended the wait |
| 130       | Interrupted                                    |
`;

const WATCHED =
  /^(?:docs\/commands\.md|packages\/sdk\/src\/(?:[^/]+\.commands|commands|command-card)\.ts|packages\/host\/src\/command\/command-(?:help|tree)\.ts|scripts\/lint\/commands(?:-page)?\.mts)$/u;

export function touchesCommands(file: string): boolean {
  return WATCHED.test(file);
}

function cell(text: string): string {
  return text.replaceAll("|", String.raw`\|`);
}

function titleOf(nouns: readonly string[]): string {
  const [first = "", ...rest] = nouns.map((noun) => `\`${noun}\``);
  return [first, ...rest].join(", ");
}

function optionLines({ command, options }: PageCommand): string[] {
  return [
    `- \`verdikt ${command}\``,
    ...options.map(([usage, help]) => `  - \`${usage}\`: ${help}`),
  ];
}

function groupText(
  nouns: readonly string[],
  commands: readonly PageCommand[],
): string {
  const optioned = commands.filter(({ options }) => options.length > 0);
  return [
    `## ${titleOf(nouns)}`,
    "",
    "| Command | What it does | Effect | Undo |",
    "| --- | --- | --- | --- |",
    ...commands.map(
      ({ command, help, effect, undo }) =>
        `| \`${cell(command)}\` | ${cell(help)} | ${effect} | ${undo === null ? "" : `\`${cell(undo)}\``} |`,
    ),
    "",
    ...(optioned.length === 0
      ? []
      : ["Options:", "", ...optioned.flatMap(optionLines), ""]),
    "Examples:",
    "",
    "```sh",
    ...commands.flatMap(({ examples }) => examples),
    "```",
    "",
  ].join("\n");
}

export function commandsPage({
  groups,
  commands,
  screens,
}: CommandsPage): string {
  const placed = new Set(groups.flat());
  const others = [
    ...new Set(
      commands.flatMap(({ noun }) => (placed.has(noun) ? [] : [noun])),
    ),
  ];
  return [
    INTRO,
    ...[...groups, ...others.map((noun) => [noun])].map((nouns) =>
      groupText(
        nouns,
        nouns.flatMap((noun) =>
          commands.filter((command) => command.noun === noun),
        ),
      ),
    ),
    "## What has no command, and why",
    "",
    "| In the app | Why |",
    "| --- | --- |",
    ...screens.map(({ name, because }) => `| \`${name}\` | ${cell(because)} |`),
    "",
  ].join("\n");
}
