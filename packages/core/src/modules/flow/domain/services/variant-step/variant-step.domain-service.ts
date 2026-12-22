import { Injectable } from "@nestjs/common";
import type {
  FlowDefinition,
  SnapshotStep,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  VariantStep,
  VariantPlace,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import { VARIANT_START_FOLDER } from "@repo/sdk/variant-path";

export interface VariantPlacesInput {
  key: string;
  stepId: string;
  round: number;
  labels: readonly string[];
}

export type VariantPlaces =
  | { kind: "places"; places: VariantPlace[] }
  | { kind: "failed"; reason: string };

type RuledStep =
  | Pick<
      Extract<Step, { kind: "skill" | "script" }>,
      "kind" | "keep" | "state" | "budget" | "foreach" | "workspace"
    >
  | Pick<Extract<Step, { kind: "flow" | "workflow" }>, "kind" | "foreach">
  | Pick<Extract<Step, { kind: "choose" }>, "kind" | "variants">
  | { kind: "ask" | "merge" | "unknown" };

const OUTSIDE_SLUG = /[^a-z0-9._-]+/gu;

const SLUG_EDGES = /^[-.]+|[-.]+$/gu;

const MARKS = /\p{Mn}/gu;

@Injectable()
export class VariantStepDomainService {
  public variantStepsOf(
    definition: Pick<FlowDefinition, "keep">,
    { steps, ids }: { steps: readonly RuledStep[]; ids: readonly string[] },
  ): (VariantStep | null)[] {
    const chosen = new Set(
      steps.flatMap((step) => (step.kind === "choose" ? [step.variants] : [])),
    );
    return steps.map((step, index) => {
      const id = ids[index] ?? "";
      if (step.kind === "flow" || step.kind === "workflow") {
        return step.foreach !== null && chosen.has(id)
          ? {
              keep: definition.keep ?? "artifacts",
              state: [],
              budget: null,
              workspace: "shared",
            }
          : null;
      }
      return (step.kind === "skill" || step.kind === "script") &&
        step.foreach !== null &&
        (chosen.has(id) || step.workspace === "own")
        ? {
            keep: step.keep ?? definition.keep ?? "artifacts",
            state: step.state,
            budget: step.budget,
            workspace: step.workspace,
          }
        : null;
    });
  }

  public variantStepOf(step: SnapshotStep | null): VariantStep | null {
    return step?.kind === "skill" ||
      step?.kind === "script" ||
      step?.kind === "flow" ||
      step?.kind === "workflow"
      ? step.variantStep
      : null;
  }

  public placesOf({
    key,
    stepId,
    round,
    labels,
  }: VariantPlacesInput): VariantPlaces {
    const folder = this.folderOf(stepId, round);
    const places: VariantPlace[] = [];
    for (const label of labels) {
      const slug = this.slugOf(label);
      const reason = this.reasonOf({ label, slug, places });
      if (reason !== null) {
        return { kind: "failed", reason };
      }
      places.push({ key, stepId, folder, label, slug });
    }
    return { kind: "places", places };
  }

  public folderOf(stepId: string, round: number): string {
    return round === 0 ? stepId : `${stepId}.${String(round + 1)}`;
  }

  public slugOf(label: string): string {
    return label
      .normalize("NFKD")
      .replace(MARKS, "")
      .toLowerCase()
      .replace(OUTSIDE_SLUG, "-")
      .replace(SLUG_EDGES, "");
  }

  private reasonOf({
    label,
    slug,
    places,
  }: {
    label: string;
    slug: string;
    places: readonly VariantPlace[];
  }): string | null {
    if (slug === "") {
      return `Variant "${label}" has no letter or digit to name its folder.`;
    }
    if (slug === VARIANT_START_FOLDER) {
      return `Variant "${label}" would take the folder ${VARIANT_START_FOLDER}/, which holds the starting point: rename it.`;
    }
    const twin = places.find((place) => place.slug === slug) ?? null;
    return twin === null
      ? null
      : `Variants "${twin.label}" and "${label}" would share the folder ${slug}/: give them distinct labels.`;
  }
}
