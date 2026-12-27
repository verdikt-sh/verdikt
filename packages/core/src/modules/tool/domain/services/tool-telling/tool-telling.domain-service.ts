import { Injectable } from "@nestjs/common";
import type { LogLine } from "@repo/core/libs/process/output-log";
import { shellWord } from "@repo/core/libs/process/shell-word";
import { closestWord } from "@repo/core/libs/spelling/closest-word";
import type {
  ToolCallOutput,
  ToolCallStatus,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import {
  DEFAULT_TOOL_TIMEOUT_MS,
  type ReadTool,
  type ToolConfirm,
  type ToolInput,
  type ToolOutput,
} from "@repo/core/modules/tool/domain/tool/tool.types";

export type ToldTool = Pick<ReadTool, "name" | "header" | "problem">;

export interface EndedCall {
  name: string;
  status: ToolCallStatus;
  exitCode: number | null;
  failure: string | null;
  outputs: ToolCallOutput[] | null;
}

export interface ToldLog {
  lines: readonly LogLine[];
  printed: number;
}

export interface ToldText {
  out: string;
  err: string;
}

export type CallWait = "answer" | "end" | "turn";

export const TOOL_COMMAND = '"$VERDIKT_COMMAND" tool';

export const TOOL_COMMAND_HELP = [
  "Scripts of this project you can run: find, read, run.",
  "",
  `${TOOL_COMMAND} list`,
  "    The folders, with their tools.",
  `${TOOL_COMMAND} list <folder>`,
  "    What each tool of a folder does.",
  `${TOOL_COMMAND} show <tool>`,
  "    Its inputs, its outputs and an example.",
  `${TOOL_COMMAND} run <tool> --<input> <value>`,
  "    Its result on stdout, its log on stderr.",
  `${TOOL_COMMAND} wait <call>`,
  "    The end of a call that takes long.",
  `${TOOL_COMMAND} check [<tool>]`,
  "    Whether a tool is written well. It runs nothing.",
  `${TOOL_COMMAND} runs --failed --since 7d`,
  "    What went wrong lately: failed runs, and noted frictions.",
  `${TOOL_COMMAND} guide`,
  "    How to write a tool.",
  "",
  "A tool may ask the user first: Verdikt shows them the question.",
  "Exit codes: 0 done, 1 refused or failed, 2 written wrong,",
  "3 waits for the user, 4 Verdikt cannot be reached, 5 still runs.",
].join("\n");

export const TOLD_LOG_LINES = 100;

const NO_TOOL = "This project has no tool yet.";
const NAMES_SHOWN = 12;
const TEXT_OUTPUT = "result";
const COLUMN_GAP = 2;
const MINUTE_MS = 60_000;
const SECOND_MS = 1000;
const ASKS: Readonly<Record<ToolConfirm, string | null>> = {
  none: null,
  once: "Asks once.",
  always: "Asks first.",
};

function table(rows: readonly (readonly string[])[]): string {
  const columns = Math.max(0, ...rows.map((row) => row.length));
  const widths = Array.from({ length: columns }, (_, column) =>
    Math.max(...rows.map((row) => row[column]?.length ?? 0)),
  );
  return rows
    .map((row) =>
      row
        .map((cell, column) => cell.padEnd((widths[column] ?? 0) + COLUMN_GAP))
        .join("")
        .trimEnd(),
    )
    .join("\n");
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function counted(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
}

function folderOf(name: string): string {
  return name.slice(0, name.indexOf("/") + 1);
}

function spoken(ms: number): string {
  return ms % MINUTE_MS === 0
    ? counted(ms / MINUTE_MS, "minute")
    : counted(ms / SECOND_MS, "second");
}

@Injectable()
export class ToolTellingDomainService {
  public folders(tools: readonly ToldTool[]): string {
    const byFolder = Map.groupBy(tools, ({ name }) => folderOf(name));
    return tools.length === 0
      ? NO_TOOL
      : table(
          [...byFolder].map(([folder, inside]) => [
            folder === "" ? "./" : folder,
            this.namesIn(inside.map(({ name }) => name.slice(folder.length))),
          ]),
        );
  }

  public within(
    tools: readonly ToldTool[],
    folders: readonly string[],
  ): string | null {
    const found = tools.filter(({ name }) =>
      folders.some(
        (folder) => name === folder || name.startsWith(`${folder}/`),
      ),
    );
    return found.length === 0
      ? null
      : table(
          found.map((tool) => [
            tool.name,
            this.optionsOf(tool.header.inputs),
            this.summaryOf(tool),
          ]),
        );
  }

  public details(tool: ToldTool): string {
    const { header, name, problem } = tool;
    if (problem !== null) {
      return `${name}\nIt cannot run. ${this.problemOf(problem)}`;
    }
    const { inputs, outputs, secrets, confirm, timeoutMs } = header;
    return [
      name,
      header.description ?? "It says nothing about what it does.",
      "",
      inputs.length === 0
        ? "It declares no input: what follows its name is passed as it is."
        : `Inputs\n${table(inputs.map((input) => this.inputRow(input)))}`,
      outputs.length === 0 ? null : this.outputsLine(outputs),
      secrets.length === 0
        ? null
        : `Secrets: ${secrets.join(", ")}. Verdikt gives them to the tool.`,
      this.confirmLine(confirm),
      timeoutMs === DEFAULT_TOOL_TIMEOUT_MS
        ? null
        : `It is stopped after ${spoken(timeoutMs)}.`,
      "",
      this.example(tool),
    ]
      .filter((line) => line !== null)
      .join("\n");
  }

  public example({
    name,
    header: { inputs },
  }: Pick<ToldTool, "name" | "header">): string {
    const options =
      inputs.length === 0 ? "[<argument>...]" : this.optionsOf(inputs);
    return `Run it with: ${TOOL_COMMAND} run ${shellWord(name)} ${options}`;
  }

  public unknown(name: string, tools: readonly ToldTool[]): string {
    const names = tools.map((tool) => tool.name);
    const near =
      names.find((known) => known.endsWith(`/${name}`)) ??
      closestWord(name, names);
    return this.unknownLines(`${name} does not exist.`, near);
  }

  public unknownFolder(
    folders: readonly string[],
    tools: readonly ToldTool[],
  ): string {
    const known = new Set(tools.map(({ name }) => folderOf(name).slice(0, -1)));
    known.delete("");
    return this.unknownLines(
      `There is no tool in ${folders.join(", ")}.`,
      closestWord(folders[0] ?? "", [...known]),
    );
  }

  public checked({ header, problem }: ToldTool): string {
    const { inputs, secrets, confirm } = header;
    if (problem !== null) {
      return this.problemOf(problem);
    }
    const said = [
      counted(inputs.length, "input"),
      secrets.length === 0 ? null : counted(secrets.length, "secret"),
      { none: null, once: "asks once", always: "asks first" }[confirm],
    ].filter((part) => part !== null);
    return `${said.join(", ")}. No problem.`;
  }

  public checkedAll(tools: readonly ToldTool[]): string {
    return tools.length === 0
      ? NO_TOOL
      : table(
          tools.map(({ name, problem }) => [
            name,
            problem === null ? "ok" : this.problemOf(problem),
          ]),
        );
  }

  public ended(call: EndedCall, log: ToldLog): ToldText {
    const { name, status, failure, exitCode } = call;
    if (status === "refused") {
      return { out: "", err: failure ?? "It did not run." };
    }
    const lines = this.logOf(log);
    if (status === "passed") {
      return this.passed(call.outputs ?? [], lines);
    }
    const isSaid = failure === null || lines.join("\n").includes(failure);
    const hasCode = exitCode !== null && exitCode !== 0;
    const said = [
      isSaid ? null : failure,
      hasCode ? `${name} failed with exit code ${String(exitCode)}.` : null,
    ].filter((line) => line !== null);
    return {
      out: "",
      err: [...lines, ...(said.length === 0 ? [`${name} failed.`] : said)].join(
        "\n",
      ),
    };
  }

  public unfinished(
    { id, name }: { id: string; name: string },
    waitsFor: CallWait,
  ): string {
    const said = {
      answer: `${name} waits for the user: Verdikt is asking them, and runs it once they say yes.`,
      end: `${name} still runs.`,
      turn: `${name} waits for its other run in this task to end.`,
    }[waitsFor];
    return `${said}\nGet its result with: ${TOOL_COMMAND} wait ${id}`;
  }

  private passed(
    outputs: readonly ToolCallOutput[],
    log: readonly string[],
  ): ToldText {
    return {
      out: this.resultOf(outputs),
      err: [
        ...log,
        ...outputs
          .filter(({ isCut }) => isCut)
          .map(
            ({ name }) =>
              `${name} is longer than 64 KiB: only its start is shown.`,
          ),
      ].join("\n"),
    };
  }

  private unknownLines(said: string, near: string | null): string {
    return [
      `${said}${near === null ? "" : ` Did you mean ${near}?`}`,
      `See them all with: ${TOOL_COMMAND} list`,
    ].join("\n");
  }

  private namesIn(names: readonly string[]): string {
    const left = names.length - NAMES_SHOWN;
    return left > 0
      ? `${names.slice(0, NAMES_SHOWN).join(", ")} and ${String(left)} more`
      : names.join(", ");
  }

  private summaryOf({ header, problem }: ToldTool): string {
    return problem === null
      ? [header.description, ASKS[header.confirm]]
          .filter((part) => part !== null)
          .join(" ")
      : `Cannot run. ${this.problemOf(problem)}`;
  }

  private problemOf({
    reason,
    line,
  }: NonNullable<ToldTool["problem"]>): string {
    return line === null ? reason : `Line ${String(line)}: ${reason}`;
  }

  private confirmLine(confirm: ToolConfirm): string | null {
    return {
      none: null,
      once: "Verdikt asks the user before its first run in a task.",
      always: "Verdikt asks the user before each run.",
    }[confirm];
  }

  private outputsLine(outputs: readonly ToolOutput[]): string {
    const said = outputs.map(
      ({ name, type, required }) =>
        `${name} (${type}${required ? "" : ", optional"})`,
    );
    return `Outputs: ${said.join(", ")}`;
  }

  private optionsOf(inputs: readonly ToolInput[]): string {
    return inputs
      .map((input) =>
        input.required ? this.optionOf(input) : `[${this.optionOf(input)}]`,
      )
      .join(" ");
  }

  private optionOf({ name, type, options }: ToolInput): string {
    if (type === "switch") {
      return `--${name}`;
    }
    return `--${name} <${type === "choice" ? options.join("|") : name}>`;
  }

  private inputRow(input: ToolInput): string[] {
    const { type, required, many, min, max, description } = input;
    const said = [
      type,
      required ? "required" : null,
      input.default === null ? null : `default ${input.default}`,
      min === null ? null : `at least ${String(min)}`,
      max === null ? null : `at most ${String(max)}`,
      many ? "may be repeated" : null,
    ].filter((part) => part !== null);
    return [`  ${this.optionOf(input)}`, said.join(", "), description ?? ""];
  }

  private resultOf(outputs: readonly ToolCallOutput[]): string {
    const [only] = outputs;
    if (only === undefined) {
      return "";
    }
    if (outputs.length === 1 && only.name === TEXT_OUTPUT) {
      return only.value ?? "";
    }
    const fields = outputs.map(
      (output) => `${JSON.stringify(output.name)}: ${this.jsonOf(output)}`,
    );
    return `{${fields.join(", ")}}`;
  }

  private jsonOf({ value, isText, isCut }: ToolCallOutput): string {
    if (value === null) {
      return "null";
    }
    return isText || isCut || !isJson(value) ? JSON.stringify(value) : value;
  }

  private logOf({ lines, printed }: ToldLog): string[] {
    const shown = lines.slice(-TOLD_LOG_LINES).map(({ text }) => text);
    const left = printed - shown.length;
    return left === 0
      ? shown
      : [`(${counted(left, "earlier line")} left out)`, ...shown];
  }
}
