import { Injectable } from "@nestjs/common";
import type { ToolCallOutput } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolOutput } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface ToolPrinted {
  text: string;
  isCut: boolean;
}

export interface ReadToolResultInput {
  printed: ToolPrinted;
  declared: readonly ToolOutput[];
  mask: (text: string) => string;
}

export type ToolResult =
  | { outputs: ToolCallOutput[]; problem: null }
  | { outputs: null; problem: string };

export type ToolFields = Readonly<Record<string, unknown>>;

const KIB = 1024;

export const TOOL_PRINTED_MOST_BYTES = KIB * KIB;

const MOST_OUTPUTS = 100;
const LONGEST_NAME = 64;
const VALUE_MOST_BYTES = 64 * KIB;
const TEXT_OUTPUT = "result";
const OBJECT_START = "{";
const UTF8 = new TextEncoder();

function exactNumber(
  ...[, value, context]: [string, unknown, { source?: string }?]
): unknown {
  return Number.isInteger(value) && !Number.isSafeInteger(value)
    ? (context?.source ?? value)
    : value;
}

function looksLikeFields(text: string): boolean {
  return text.trimStart().startsWith(OBJECT_START);
}

@Injectable()
export class ToolResultDomainService {
  public read({ printed, declared, mask }: ReadToolResultInput): ToolResult {
    const fields = this.fieldsIn(printed.text);
    if (fields === null && printed.isCut && looksLikeFields(printed.text)) {
      return this.refused(
        "It printed more than 1 MiB on stdout, so its JSON cannot be read.",
      );
    }
    const given = fields ?? this.textIn(printed.text);
    const names = Object.keys(given);
    if (names.length > MOST_OUTPUTS) {
      return this.refused(
        `It gave ${String(names.length)} outputs: a tool gives ${String(MOST_OUTPUTS)} at most.`,
      );
    }
    const long = names.find((name) => name.length > LONGEST_NAME);
    if (long !== undefined) {
      return this.refused(
        `The name of an output holds ${String(LONGEST_NAME)} characters at most, not ${mask(long)}.`,
      );
    }
    const missing = declared
      .filter(({ name, required }) => required && !Object.hasOwn(given, name))
      .map(({ name }) => name);
    if (missing.length > 0) {
      return this.refused(
        `It did not give ${missing.join(", ")}. A tool prints its outputs as one JSON object on stdout.`,
      );
    }
    return {
      outputs: Object.entries(given).map(([name, value]) =>
        this.outputOf({
          name: mask(name),
          value: this.shown(value, mask),
          isText: typeof value === "string",
        }),
      ),
      problem: null,
    };
  }

  public isFields(value: unknown): value is ToolFields {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  public fieldsIn(text: string): ToolFields | null {
    if (!looksLikeFields(text)) {
      return null;
    }
    try {
      const read: unknown = JSON.parse(text, exactNumber);
      return this.isFields(read) ? read : null;
    } catch {
      return null;
    }
  }

  public shown(
    value: unknown,
    mask: ReadToolResultInput["mask"],
  ): string | null {
    if (value === null) {
      return null;
    }
    if (typeof value === "string") {
      return mask(value);
    }
    return mask(
      JSON.stringify(value, (_key, inner: unknown) =>
        typeof inner === "string" ? mask(inner) : inner,
      ),
    );
  }

  private refused(problem: string): ToolResult {
    return { outputs: null, problem };
  }

  private textIn(text: string): ToolFields {
    const kept = text.trimEnd();
    return kept === "" ? {} : { [TEXT_OUTPUT]: kept };
  }

  private outputOf({
    name,
    value,
    isText,
  }: Omit<ToolCallOutput, "isCut">): ToolCallOutput {
    const bytes = value === null ? null : UTF8.encode(value);
    if (bytes === null || bytes.length <= VALUE_MOST_BYTES) {
      return { name, value, isText, isCut: false };
    }
    const start = new TextDecoder().decode(
      bytes.subarray(0, VALUE_MOST_BYTES),
      {
        stream: true,
      },
    );
    return { name, value: start, isText, isCut: true };
  }
}
