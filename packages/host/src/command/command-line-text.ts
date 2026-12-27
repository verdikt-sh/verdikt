import type {
  CallAnswer,
  CommandOutput,
  CommandPlan,
} from "@repo/host/command/command-plan";
import { isAnswerOf, planned } from "@repo/host/command/command-plan";
import type { CommandInstall } from "@repo/sdk";

type InstallPath =
  | "commandInstall.get"
  | "commandInstall.install"
  | "commandInstall.remove";

type Said = (install: CommandInstall) => string;

function pathWords({ onPath, name, pathLine }: CommandInstall): string[] {
  return onPath || pathLine === null
    ? []
    : [
        `Your terminal does not look there yet. Add this line to its startup file, then open a new terminal to use ${name}:`,
        pathLine,
      ];
}

export function statusText(install: CommandInstall): string {
  const { name, file, state } = install;
  if (state === "installed") {
    return [`${name} is installed: ${file}`, ...pathWords(install)].join("\n");
  }
  if (state === "moved") {
    return `${name} is installed for another copy of Verdikt, or an older one: ${file}\nRepair it with: verdikt command-line install`;
  }
  return state === "in-the-way"
    ? `Another program is named ${name}: ${file}\nVerdikt leaves it alone. Move it away to install the command.`
    : `${name} is not installed. Install it with: verdikt command-line install`;
}

export function installedText(install: CommandInstall): string {
  return [
    `Installed ${install.name} in ${install.file}`,
    ...pathWords(install),
  ].join("\n");
}

export function removedText({ name }: CommandInstall): string {
  return `Removed ${name} from your terminal. Install it again in Settings, General.`;
}

export function absentText({ name }: CommandInstall): string {
  return `${name} is not installed. Nothing was removed.`;
}

export function installPlan(path: InstallPath, said: Said): CommandPlan {
  return {
    kind: "do",
    calls: [planned(path, { input: undefined, about: { title: null } })],
    after: (answers) => Promise.resolve(outputOf(answers, { path, said })),
  };
}

function outputOf(
  answers: readonly CallAnswer[],
  { path, said }: { path: InstallPath; said: Said },
): CommandOutput | null {
  const [answer] = answers.filter((one) => isAnswerOf(path, one));
  return answer === undefined
    ? null
    : { data: answer.output, text: said(answer.output) };
}
