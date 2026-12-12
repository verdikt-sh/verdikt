import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type ProbeStart = { args: string[]; cwd: string };

export type TitleStart = {
  args: string[];
  cwd: string;
  prompt: string;
  entrypoint: string | null;
};

export type ClaudeTitleScenario = { title: string; titleDelayMs: number };

export type ClaudeReportScenario = {
  writing: string | null;
  comparing: string | null;
  reportDelayMs: number;
};

export type ReportStart = {
  args: string[];
  cwd: string;
  prompt: string;
  pid: number;
};

type StartLine =
  | ({ kind: "probe" } & ProbeStart)
  | ({ kind: "title" } & TitleStart)
  | ({ kind: "report" } & ReportStart);

export type ClaudePrintModel = {
  value: string;
  displayName: string;
  description: string | null;
  supportedEffortLevels: string[] | null;
  supportsFastMode: boolean;
  disabled: boolean;
  resolvedModel: string | null;
};

export type ClaudePrintScenario = {
  models: ClaudePrintModel[];
  appliedModel: string | null;
  ownSettings: Record<string, unknown> | null;
  silent: boolean;
};

export const CLAUDE_PRINT_ENV = {
  scenario: "FAKE_CLAUDE_PRINT",
  state: "FAKE_CLAUDE_PRINT_STATE",
} as const;

export const fakeClaudePrint = fileURLToPath(
  new URL("fake-claude-print.mts", import.meta.url),
);

function startsIn(stateFile: string): StartLine[] {
  if (!existsSync(stateFile)) return [];
  return readFileSync(stateFile, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as StartLine);
}

export function probeStartsIn(stateFile: string): ProbeStart[] {
  return startsIn(stateFile).flatMap((line) =>
    line.kind === "probe" ? [{ args: line.args, cwd: line.cwd }] : [],
  );
}

export function titleStartsIn(stateFile: string): TitleStart[] {
  return startsIn(stateFile).flatMap((line) =>
    line.kind === "title"
      ? [
          {
            args: line.args,
            cwd: line.cwd,
            prompt: line.prompt,
            entrypoint: line.entrypoint,
          },
        ]
      : [],
  );
}

export function reportStartsIn(stateFile: string): ReportStart[] {
  return startsIn(stateFile).filter((line) => line.kind === "report");
}
