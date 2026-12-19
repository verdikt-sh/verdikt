import type { FrozenScript } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { VariantKind } from "@repo/core/modules/flow/domain/services/step-choice/step-choice.domain-service";

export interface NotifyAskInput {
  ask: "ask" | "choose" | "confirm";
  question: string | null;
  flow: string;
  run: string;
  step: string;
  with: Readonly<Record<string, string>>;
  variants: NotifyVariant[];
}

export interface NotifyVariant {
  label: string;
  rank: number | null;
  score: number | null;
  why: string[];
  kind: VariantKind | null;
  minutes: number | null;
  artifacts: string[];
}

export class FlowAskOpenedEvent {
  public constructor(
    public readonly props: {
      runId: string;
      taskId: string;
      seq: number;
      askId: string;
      flow: string;
      script: FrozenScript;
      secrets: string[];
      input: NotifyAskInput;
    },
  ) {}
}
