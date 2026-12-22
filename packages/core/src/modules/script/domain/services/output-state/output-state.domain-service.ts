import { Injectable } from "@nestjs/common";

export const OUTPUT_TONES = ["ok", "warn", "bad", "neutral"] as const;
export type OutputTone = (typeof OUTPUT_TONES)[number];

export const OUTPUT_ROWS_KEPT = 20;

export interface OutputChecks {
  passed: number;
  running: number;
  failed: number;
}

export interface OutputRow {
  label: string;
  value: string | null;
  tone: OutputTone | null;
}

export interface OutputState {
  label: string;
  state: string | null;
  tone: OutputTone;
  checks: OutputChecks | null;
  rows: OutputRow[];
}

type Fields = (key: string) => unknown;

function fieldsOf(value: unknown): Fields | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return (key) => {
    const field: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
    return field;
  };
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function toneOf(value: unknown): OutputTone | null {
  return OUTPUT_TONES.find((tone) => tone === value) ?? null;
}

function countOf(value: unknown): number | null {
  return Number.isSafeInteger(value) && Number(value) >= 0
    ? Number(value)
    : null;
}

function checksOf(value: unknown): OutputChecks | null {
  const field = fieldsOf(value);
  if (field === null) {
    return null;
  }
  const passed = countOf(field("passed"));
  const running = countOf(field("running"));
  const failed = countOf(field("failed"));
  if (passed === null || running === null || failed === null) {
    return null;
  }
  return { passed, running, failed };
}

function rowOf(value: unknown): OutputRow | null {
  const field = fieldsOf(value);
  const label = field === null ? null : textOf(field("label"));
  if (field === null || label === null) {
    return null;
  }
  return { label, value: textOf(field("value")), tone: toneOf(field("tone")) };
}

@Injectable()
export class OutputStateDomainService {
  public parsed(stdout: string): OutputState | null {
    let read: unknown;
    try {
      read = JSON.parse(stdout);
    } catch {
      return null;
    }
    const field = fieldsOf(read);
    const label = field === null ? null : textOf(field("label"));
    if (field === null || label === null) {
      return null;
    }
    const rows = field("rows");
    return {
      label,
      state: textOf(field("state")),
      tone: toneOf(field("tone")) ?? "neutral",
      checks: checksOf(field("checks")),
      rows: Array.isArray(rows)
        ? rows
            .map(rowOf)
            .filter((row) => row !== null)
            .slice(0, OUTPUT_ROWS_KEPT)
        : [],
    };
  }
}
