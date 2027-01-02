import {
  type VersionedJson,
  versionedJson,
} from "@repo/core/libs/json/versioned-json";
import type { FlowSnapshot } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { flowSnapshotSchema } from "@repo/core/modules/flow/mappers/flow-snapshot-flow.mapper";
import {
  snapshotStepV1Schema,
  snapshotStepV2Schema,
} from "@repo/core/modules/flow/mappers/flow-snapshot-step.mapper";
import { z } from "zod";

export function flowSnapshotJson(
  stepIds: StepIdDomainService,
): VersionedJson<FlowSnapshot> {
  return versionedJson(
    z.object({
      name: z.string(),
      argument: z.string(),
      steps: z.array(snapshotStepV1Schema),
    }),
  )
    .nextVersion(
      z.object({
        name: z.string(),
        argument: z.string(),
        steps: z.array(snapshotStepV2Schema),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) => ({ ...step, args: null })),
      }),
    )
    .nextVersion<FlowSnapshot>(flowSnapshotSchema, (snapshot) => {
      const ids = stepIds.idsOf(
        snapshot.steps.map(({ skill }) => ({ id: null, skill })),
      );
      return {
        ...snapshot,
        inputs: [],
        labels: [],
        launch: null,
        skills: null,
        argumentSecret: false,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        outside: null,
        steps: snapshot.steps.map((step, index) => ({
          ...step,
          kind: "skill" as const,
          id: ids[index] ?? step.skill,
          outputs: null,
          route: null,
          session: "new" as const,
          foreach: null,
          confirm: false,
          notify: null,
          mcp: [],
          tools: [],
          variantStep: null,
          agent: null,
        })),
      };
    })
    .nextVersion<FlowSnapshot>(flowSnapshotSchema, (snapshot) => snapshot);
}
