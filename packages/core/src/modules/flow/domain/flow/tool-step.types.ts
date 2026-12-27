import type {
  DefinedRoute,
  NotifyScript,
  OutputDeclaration,
  SnapshotNotify,
  SnapshotOutput,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import type { VariantStep } from "@repo/core/modules/flow/domain/flow/variant.types";
import type { ToolVersion } from "@repo/core/modules/tool/domain/tool/tool.types";

export type GivenValue = string | string[];

export type GivenValues =
  | { kind: "named"; values: Readonly<Record<string, GivenValue>> }
  | { kind: "arguments"; values: string[] };

export interface ToolStep {
  kind: "tool";
  id: string | null;
  tool: string;
  given: GivenValues;
  foreach: string | null;
  outputs: OutputDeclaration[] | null;
  confirm: boolean;
  notify: NotifyScript | null;
  place: ProblemPlace | null;
  route: DefinedRoute | null;
}

export interface SnapshotToolStep {
  kind: "tool";
  id: string;
  tool: ToolVersion;
  given: GivenValues;
  transition: "goes-on";
  foreach: string | null;
  variantStep: VariantStep | null;
  outputs: SnapshotOutput[] | null;
  route: StepRoute | null;
  confirm: boolean;
  notify: SnapshotNotify | null;
}

export interface NamedTools {
  name: string;
  versions: ToolVersion[];
}

export function hasConfirm<Step extends { kind: string }>(
  step: Step | null | undefined,
): step is Extract<Step, { kind: "skill" | "script" | "tool" }> {
  return (
    step?.kind === "skill" || step?.kind === "script" || step?.kind === "tool"
  );
}
