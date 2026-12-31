import type {
  FlowSnapshot,
  InputValue,
  ItemValue,
  OutputDeclaration,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { VariantValues } from "@repo/core/modules/flow/domain/flow/variant.types";

export type OutputPart = "outputs" | "answer";

export type VariantPart = "dir" | "variants";

export type Reference =
  | { kind: "input"; name: string; part: "value" | "type" }
  | { kind: "output"; step: string; part: OutputPart; key: string }
  | { kind: "variant"; step: string; part: VariantPart }
  | { kind: "round" }
  | { kind: "item"; field: string | null };

export interface ReferringStep {
  id: string;
  args: string | null;
  foreach: string | null;
  outputs: readonly Pick<OutputDeclaration, "key" | "secret">[] | null;
  answers: readonly string[] | null;
  chooses: string | null;
  anyOutput: boolean;
}

export interface ReferenceProblem {
  step: number;
  written: string;
  reason: string;
}

export type OutputValues = Readonly<
  Record<string, { outputs: Readonly<Record<string, string>> }>
>;

export interface PlayedItem {
  step: string;
  value: ItemValue;
}

export interface ReferenceValues {
  inputs: readonly InputValue[];
  outputs: OutputValues;
  round: number;
  masked: boolean;
  item: PlayedItem | null;
  variants: VariantValues;
}

export interface StepArgument {
  given: string;
  secret: boolean;
}

export type SecretSources = Pick<FlowSnapshot, "inputs" | "steps">;

export type ArgumentSource = Pick<FlowSnapshot, "argument" | "argumentSecret">;

export type InputSource = ArgumentSource & Pick<FlowSnapshot, "inputs">;

export interface ShownInput {
  name: string;
  value: string;
}

export type ListValues = Omit<ReferenceValues, "masked" | "item" | "variants">;

export interface OutputData {
  step: string | null;
  key: string;
  value: string;
}

export interface Substituted {
  text: string;
  data: OutputData[];
}
