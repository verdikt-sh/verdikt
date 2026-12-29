import { Injectable } from "@nestjs/common";
import { closestWord } from "@repo/core/libs/spelling/closest-word";
import {
  DURATION_WORDS,
  writtenDurationMs,
} from "@repo/core/libs/text/written-duration";
import {
  ToolInputValueVO,
  type ToolValueMismatch,
} from "@repo/core/libs/value-objects/tool-input-value.vo";
import { SECRET_NAME_PATTERN } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import {
  DEFAULT_TOOL_TIMEOUT_MS,
  type HeaderProblem,
  TOOL_INPUT_TYPES,
  TOOL_OUTPUT_TYPES,
  type ToolConfirm,
  type ToolInput,
  type ToolOutput,
  type ToolValues,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import {
  type Document,
  isMap,
  isScalar,
  LineCounter,
  parseDocument,
} from "yaml";

export interface ReadValues {
  values: ToolValues;
  problems: HeaderProblem[];
}

type Path = readonly string[];

type Fields = Readonly<Record<string, unknown>>;

interface Reading {
  document: Document;
  lines: LineCounter;
  problems: HeaderProblem[];
}

const INPUT_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/u;
const OUTPUT_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u;
const MOST_OUTPUTS = 100;
const INPUT_KEYS = [
  "type",
  "required",
  "default",
  "options",
  "min",
  "max",
  "many",
  "description",
];
const OUTPUT_KEYS = ["type", "required"];
const INPUT_TYPE_WORDS = "text, number, choice, file or switch";
const OUTPUT_TYPE_WORDS = "url, text, file or summary";
const MISMATCHES: Readonly<Record<ToolValueMismatch, string>> = {
  "not-an-option": "not one of its options",
  "not-a-switch": "true or false",
  "not-a-number": "not a number",
  "out-of-range": "outside its min and max",
};
const NOT_YAML = "The header is not valid YAML";

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function scalarText(value: unknown): string | null {
  return typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
    ? String(value)
    : null;
}

function shown(value: unknown): string {
  return scalarText(value) ?? JSON.stringify(value);
}

function repeatedIn(names: readonly string[]): string | null {
  return names.find((name, index) => names.indexOf(name) !== index) ?? null;
}

@Injectable()
export class ToolValuesDomainService {
  public read(yaml: string): ReadValues {
    const lines = new LineCounter();
    const document = parseDocument(yaml, { lineCounter: lines });
    const [error] = document.errors;
    if (error !== undefined) {
      const [cause = ""] = error.message.split("\n");
      return this.unread({
        reason: `${NOT_YAML}: ${cause.replace(/ at line \d+, column \d+:?$/u, "")}`,
        line: this.lineAt(lines, Math.min(error.pos[0], yaml.trimEnd().length)),
      });
    }
    const reading: Reading = { document, lines, problems: [] };
    const written = this.writtenIn(reading);
    if (written === null) {
      return this.unread({
        reason: `${NOT_YAML}: it holds too many aliases`,
        line: this.lineAt(lines, yaml.length - yaml.trimStart().length),
      });
    }
    return {
      values: {
        inputs: "inputs" in written ? this.inputs(reading, written.inputs) : [],
        outputs:
          "outputs" in written ? this.outputs(reading, written.outputs) : [],
        secrets:
          "secrets" in written ? this.secrets(reading, written.secrets) : [],
        confirm:
          "confirm" in written
            ? this.confirm(reading, written.confirm)
            : "none",
        timeoutMs:
          "timeout" in written
            ? this.timeoutMs(reading, written.timeout)
            : DEFAULT_TOOL_TIMEOUT_MS,
        notifier: this.notifier(reading, written.notifier ?? false),
      },
      problems: reading.problems,
    };
  }

  private unread(problem: HeaderProblem): ReadValues {
    return {
      values: {
        inputs: [],
        outputs: [],
        secrets: [],
        confirm: "always",
        timeoutMs: DEFAULT_TOOL_TIMEOUT_MS,
        notifier: false,
      },
      problems: [problem],
    };
  }

  private writtenIn({ document }: Reading): Fields | null {
    try {
      const written: unknown = document.toJS();
      return isFields(written) ? written : {};
    } catch {
      return null;
    }
  }

  private confirm(reading: Reading, value: unknown): ToolConfirm {
    if (value === true) {
      return "always";
    }
    if (value === "once") {
      return "once";
    }
    if (value === false) {
      return "none";
    }
    this.fail(reading, {
      path: ["confirm"],
      reason:
        value === null
          ? "`confirm:` is true or once."
          : `\`confirm:\` is true or once, not \`${shown(value)}\`.`,
    });
    return "always";
  }

  private notifier(reading: Reading, value: unknown): boolean {
    if (typeof value === "boolean") {
      return value;
    }
    this.fail(reading, {
      path: ["notifier"],
      reason: "`notifier:` is true or false.",
    });
    return false;
  }

  private timeoutMs(reading: Reading, value: unknown): number {
    const timeout =
      typeof value === "string" ? writtenDurationMs(value.trim()) : null;
    if (timeout === null) {
      this.fail(reading, {
        path: ["timeout"],
        reason: `\`timeout:\` is ${DURATION_WORDS}.`,
      });
    }
    return timeout ?? DEFAULT_TOOL_TIMEOUT_MS;
  }

  private secrets(reading: Reading, value: unknown): string[] {
    const path = ["secrets"];
    const names = this.namesIn(value);
    if (names === null) {
      this.fail(reading, {
        path,
        reason: "`secrets:` is a list of names, such as [MY_API_KEY].",
      });
      return [];
    }
    const wrong = names.find((name) => !SECRET_NAME_PATTERN.test(name));
    if (wrong !== undefined) {
      this.fail(reading, {
        path,
        reason: `A secret is named like MY_API_KEY, not \`${wrong}\`.`,
      });
    }
    this.failOnRepeat(reading, { path, names });
    return names;
  }

  private outputs(reading: Reading, value: unknown): ToolOutput[] {
    const path = ["outputs"];
    const names = isFields(value) ? Object.keys(value) : this.namesIn(value);
    if (names === null) {
      this.fail(reading, {
        path,
        reason: "`outputs:` is a list of names, such as [count, id].",
      });
      return [];
    }
    if (names.length > MOST_OUTPUTS) {
      this.fail(reading, {
        path,
        reason: `\`outputs:\` names ${String(MOST_OUTPUTS)} outputs at most.`,
      });
      return [];
    }
    const wrong = names.find((name) => !OUTPUT_NAME.test(name));
    if (wrong !== undefined) {
      this.fail(reading, {
        path: isFields(value) ? [...path, wrong] : path,
        reason: `An output is named with letters, digits and _, 64 at most, not \`${wrong}\`.`,
      });
    }
    this.failOnRepeat(reading, { path, names });
    return names.map((name) =>
      isFields(value)
        ? this.output(reading, { name, value: value[name] })
        : { name, type: "text", required: true },
    );
  }

  private output(
    reading: Reading,
    { name, value }: { name: string; value: unknown },
  ): ToolOutput {
    const path = ["outputs", name];
    if (!isFields(value)) {
      this.fail(reading, {
        path,
        reason: `\`${name}\` is written as ${name}: { type: text }.`,
      });
      return { name, type: "text", required: true };
    }
    this.failOnUnknown(reading, { path, value, known: OUTPUT_KEYS });
    const written = value.type ?? "text";
    const type = TOOL_OUTPUT_TYPES.find((known) => known === written) ?? null;
    if (type === null) {
      this.fail(reading, {
        path: [...path, "type"],
        reason: `The type of \`${name}\` is ${OUTPUT_TYPE_WORDS}.`,
      });
    }
    return {
      name,
      type: type ?? "text",
      required: this.flag(reading, { path, value, key: "required" }) ?? true,
    };
  }

  private inputs(reading: Reading, value: unknown): ToolInput[] {
    if (!isFields(value)) {
      this.fail(reading, {
        path: ["inputs"],
        reason:
          "`inputs:` gives each input its line, such as name: { type: text }.",
      });
      return [];
    }
    return Object.entries(value).flatMap(([name, written]) => {
      const path = ["inputs", name];
      if (!INPUT_NAME.test(name)) {
        this.fail(reading, {
          path,
          reason: `An input is named with letters, digits, - and _, not \`${name}\`.`,
        });
        return [];
      }
      if (!isFields(written)) {
        this.fail(reading, {
          path,
          reason: `\`${name}\` is written as ${name}: { type: text }.`,
        });
        return [];
      }
      return [this.input(reading, { name, value: written })];
    });
  }

  private input(
    reading: Reading,
    { name, value }: { name: string; value: Fields },
  ): ToolInput {
    const path = ["inputs", name];
    this.failOnUnknown(reading, { path, value, known: INPUT_KEYS });
    const written = value.type ?? "text";
    const type = TOOL_INPUT_TYPES.find((known) => known === written) ?? null;
    if (type === null) {
      this.fail(reading, {
        path: [...path, "type"],
        reason: `The type of \`${name}\` is ${INPUT_TYPE_WORDS}.`,
      });
    }
    const input: ToolInput = {
      name,
      type: type ?? "text",
      required: this.flag(reading, { path, value, key: "required" }) ?? false,
      default: this.words(reading, { path, value, key: "default" }),
      options: this.options(reading, { path, value }),
      min: this.limit(reading, { path, value, key: "min" }),
      max: this.limit(reading, { path, value, key: "max" }),
      many: this.flag(reading, { path, value, key: "many" }) ?? false,
      description: this.words(reading, { path, value, key: "description" }),
    };
    const mismatch = this.mismatchOf(input);
    if (mismatch !== null) {
      this.fail(reading, { path, reason: mismatch });
    }
    return input;
  }

  private mismatchOf(input: ToolInput): string | null {
    const { name, type, options, min, max } = input;
    if (type === "choice" && options.length === 0) {
      return `\`${name}\` is a choice, so it lists its options.`;
    }
    if (min !== null && max !== null && min > max) {
      return `The min of \`${name}\` is above its max.`;
    }
    return input.default === null
      ? null
      : this.defaultMismatch(input, input.default);
  }

  private defaultMismatch(input: ToolInput, written: string): string | null {
    const mismatch = new ToolInputValueVO({ input, written }).mismatch();
    return mismatch === null
      ? null
      : `The default of \`${input.name}\` is ${MISMATCHES[mismatch]}.`;
  }

  private flag(
    reading: Reading,
    { path, value, key }: { path: Path; value: Fields; key: string },
  ): boolean | null {
    if (!(key in value)) {
      return null;
    }
    const written = value[key];
    if (typeof written === "boolean") {
      return written;
    }
    this.fail(reading, {
      path: [...path, key],
      reason: `\`${key}\` of \`${path.at(-1) ?? ""}\` is true or false.`,
    });
    return null;
  }

  private limit(
    reading: Reading,
    { path, value, key }: { path: Path; value: Fields; key: string },
  ): number | null {
    if (!(key in value)) {
      return null;
    }
    const written = value[key];
    if (typeof written === "number" && Number.isFinite(written)) {
      return written;
    }
    this.fail(reading, {
      path: [...path, key],
      reason: `\`${key}\` of \`${path.at(-1) ?? ""}\` is a number.`,
    });
    return null;
  }

  private words(
    reading: Reading,
    { path, value, key }: { path: Path; value: Fields; key: string },
  ): string | null {
    if (!(key in value)) {
      return null;
    }
    const written = scalarText(value[key]);
    if (written === null) {
      this.fail(reading, {
        path: [...path, key],
        reason: `\`${key}\` of \`${path.at(-1) ?? ""}\` is one value.`,
      });
    }
    return written;
  }

  private options(
    reading: Reading,
    { path, value }: { path: Path; value: Fields },
  ): string[] {
    if (!("options" in value)) {
      return [];
    }
    const options = this.namesIn(value.options);
    if (options === null) {
      this.fail(reading, {
        path: [...path, "options"],
        reason: `\`options\` of \`${path.at(-1) ?? ""}\` is a list, such as [one, two].`,
      });
    }
    return options ?? [];
  }

  private namesIn(value: unknown): string[] | null {
    if (!Array.isArray(value)) {
      return null;
    }
    const names = value.map(scalarText);
    return names.every((name) => name !== null) ? names : null;
  }

  private failOnRepeat(
    reading: Reading,
    { path, names }: { path: Path; names: readonly string[] },
  ): void {
    const repeated = repeatedIn(names);
    if (repeated !== null) {
      this.fail(reading, {
        path,
        reason: `\`${path.join(".")}:\` names \`${repeated}\` twice.`,
      });
    }
  }

  private failOnUnknown(
    reading: Reading,
    {
      path,
      value,
      known,
    }: { path: Path; value: Fields; known: readonly string[] },
  ): void {
    for (const key of Object.keys(value)) {
      if (!known.includes(key)) {
        const closest = closestWord(key, known);
        const hint = closest === null ? "" : ` Did you mean \`${closest}\`?`;
        this.fail(reading, {
          path: [...path, key],
          reason: `Unknown key \`${key}\` in \`${path.at(-1) ?? ""}\`.${hint}`,
        });
      }
    }
  }

  private fail(
    reading: Reading,
    { path, reason }: { path: Path; reason: string },
  ): void {
    reading.problems.push({ reason, line: this.lineOf(reading, path) });
  }

  private lineOf({ document, lines }: Reading, path: Path): number {
    let line = 1;
    let node: unknown = document.contents;
    for (const key of path) {
      if (!isMap(node)) {
        return line;
      }
      const pair = node.items.find(
        (item) => isScalar(item.key) && String(item.key.value) === key,
      );
      if (pair === undefined) {
        return line;
      }
      const start = isScalar(pair.key) ? (pair.key.range?.[0] ?? null) : null;
      line = start === null ? line : this.lineAt(lines, start);
      node = pair.value;
    }
    return line;
  }

  private lineAt(lines: LineCounter, offset: number): number {
    return Math.max(1, lines.linePos(offset).line);
  }
}
