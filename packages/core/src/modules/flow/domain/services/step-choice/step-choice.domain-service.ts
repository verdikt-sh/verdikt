import { Injectable } from "@nestjs/common";
import { OUTCOME_OUTPUT } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";

export type VariantKind = "skill" | "script" | "tool" | "flow" | "workflow";

export type RuledOut = "failed" | "skipped";

export interface Variant {
  label: string;
  ruledOut: RuledOut | null;
  kind: VariantKind;
  agent: AgentName | null;
  flow: string | null;
  stepCount: number | null;
  durationMs: number | null;
  outputs: Readonly<Record<string, string>>;
}

export interface JudgePick {
  choice: string;
  reasons: string | null;
}

export interface RankedVariant extends Variant {
  rank: number | null;
  score: number | null;
  why: string[];
}

export interface Choice {
  variants: RankedVariant[];
  suggested: string | null;
  reasons: string[];
}

export interface ChoiceInput {
  variants: readonly Variant[];
  pick: JudgePick | null;
}

interface RankEntry {
  label: string;
  score: number | null;
  why: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function entryOf(value: unknown): RankEntry | null {
  if (!isRecord(value) || typeof value.label !== "string") {
    return null;
  }
  const { label, score, why } = value;
  return {
    label: label.trim(),
    score: typeof score === "number" ? score : null,
    why:
      typeof why === "string"
        ? linesOf(why)
        : Array.isArray(why)
          ? why.filter((line): line is string => typeof line === "string")
          : [],
  };
}

function parsedList(text: string): unknown[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function linesOf(text: string | null): string[] {
  return (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

@Injectable()
export class StepChoiceDomainService {
  public choiceOf({ variants, pick }: ChoiceInput): Choice {
    const ranking = pick === null ? [] : this.rankingOf(pick.choice);
    const labels = new Set(variants.map(({ label }) => label));
    const known = ranking.filter(({ label }) => labels.has(label));
    const ranked = known.flatMap((entry, at) => {
      const variant = variants.find(({ label }) => label === entry.label);
      return variant === undefined
        ? []
        : [
            {
              ...variant,
              rank: at + 1,
              score: entry.score,
              why: entry.why,
            },
          ];
    });
    const rest = variants
      .filter(({ label }) => !known.some((entry) => entry.label === label))
      .map((variant) => ({ ...variant, rank: null, score: null, why: [] }));
    return {
      variants: [...ranked, ...rest],
      suggested:
        ranked.find(({ ruledOut }) => ruledOut === null)?.label ?? null,
      reasons: linesOf(pick?.reasons ?? null),
    };
  }

  public outputsOf(
    choice: Choice,
    label: string,
  ): Record<string, string> | null {
    const variant = choice.variants.find(
      (one) => one.label === label && one.ruledOut === null,
    );
    return variant === undefined
      ? null
      : { ...variant.outputs, [OUTCOME_OUTPUT]: label };
  }

  private rankingOf(choice: string): RankEntry[] {
    const text = choice.trim();
    const list = text.startsWith("[") ? parsedList(text) : null;
    if (list === null) {
      return [{ label: text, score: null, why: [] }];
    }
    return list.flatMap((value) => {
      const entry = entryOf(value);
      return entry === null ? [] : [entry];
    });
  }
}
