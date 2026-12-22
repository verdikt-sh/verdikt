import {
  type VersionedJson,
  versionedJson,
} from "@repo/core/libs/json/versioned-json";
import {
  type FlowSnapshot,
  STEP_SESSIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { snapshotSchemasOf } from "@repo/core/modules/flow/mappers/flow-snapshot-flow.mapper";
import {
  inputValueSchema,
  outputDeclarationsSchema,
  snapshotAskStepSchema,
  snapshotChooseStepSchema,
  snapshotHeadSchema,
  snapshotLaunchSchema,
  snapshotNotifySchema,
  snapshotOutputsSchema,
  snapshotScriptStepSchema,
  snapshotScriptStepV2Schema,
  snapshotStepSchema,
  snapshotStepV1Schema,
  snapshotStepV2Schema,
  snapshotStepV3Schema,
  snapshotStepV4Schema,
  snapshotStepV5Schema,
  snapshotStepV6Schema,
  stepRouteSchema,
} from "@repo/core/modules/flow/mappers/flow-snapshot-step.mapper";
import type {
  SnapshotV5,
  SnapshotV6,
  SnapshotV7,
  SnapshotV8,
  SnapshotV9,
  SnapshotV10,
  SnapshotV11,
  SnapshotV12,
  SnapshotV13,
  SnapshotV14,
  SnapshotV15,
  SnapshotV16,
  SnapshotV17,
  SnapshotV18,
  SnapshotV19,
  SnapshotV20,
} from "@repo/core/modules/flow/mappers/flow-snapshot-versions.mapper";
import { z } from "zod";

const skillStepV12Schema = snapshotStepV3Schema.extend({
  outputs: snapshotOutputsSchema,
  route: stepRouteSchema.nullable(),
  session: z.enum(STEP_SESSIONS),
  foreach: z.string().nullable(),
  confirm: z.boolean(),
});

const skillStepV13Schema = skillStepV12Schema.extend({
  notify: snapshotNotifySchema,
});

const scriptStepV12Schema = snapshotScriptStepSchema.extend({
  outputs: snapshotOutputsSchema,
  route: stepRouteSchema.nullable(),
  secrets: z.array(z.string()),
  foreach: z.string().nullable(),
  confirm: z.boolean(),
});

const askStepV13Schema = snapshotAskStepSchema.extend({
  notify: snapshotNotifySchema,
});

const snapshotSchemas = snapshotSchemasOf(snapshotStepSchema);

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
    .nextVersion<Omit<SnapshotV5, "launch">>(
      z.object({
        name: z.string(),
        argument: z.string(),
        steps: z.array(snapshotStepV3Schema),
      }),
      (snapshot) => {
        const ids = stepIds.idsOf(
          snapshot.steps.map(({ skill }) => ({ id: null, skill })),
        );
        return {
          ...snapshot,
          steps: snapshot.steps.map((step, index) => ({
            ...step,
            kind: "skill" as const,
            id: ids[index] ?? step.skill,
          })),
        };
      },
    )
    .nextVersion<Omit<SnapshotV5, "launch">>(
      z.object({
        name: z.string(),
        argument: z.string(),
        steps: z.array(
          z.discriminatedUnion("kind", [
            snapshotStepV3Schema,
            snapshotScriptStepSchema,
          ]),
        ),
      }),
      (snapshot) => snapshot,
    )
    .nextVersion<SnapshotV5>(
      z.object({
        name: z.string(),
        argument: z.string(),
        steps: z.array(
          z.discriminatedUnion("kind", [
            snapshotStepV3Schema,
            snapshotScriptStepSchema,
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({ ...snapshot, launch: null }),
    )
    .nextVersion<SnapshotV6>(
      z.object({
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(
          z.discriminatedUnion("kind", [
            snapshotStepV3Schema.extend({
              outputs: outputDeclarationsSchema,
            }),
            snapshotScriptStepSchema.extend({
              outputs: outputDeclarationsSchema,
            }),
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        inputs: [],
        steps: snapshot.steps.map((step) => ({ ...step, outputs: null })),
      }),
    )
    .nextVersion<SnapshotV7>(
      z.object({
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(
          z.discriminatedUnion("kind", [
            snapshotStepV3Schema.extend({
              outputs: outputDeclarationsSchema,
              route: stepRouteSchema.nullable(),
            }),
            snapshotScriptStepSchema.extend({
              outputs: outputDeclarationsSchema,
              route: stepRouteSchema.nullable(),
            }),
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) => ({ ...step, route: null })),
      }),
    )
    .nextVersion<SnapshotV8>(
      z.object({
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(
          z.discriminatedUnion("kind", [
            snapshotStepV3Schema.extend({
              outputs: outputDeclarationsSchema,
              route: stepRouteSchema.nullable(),
            }),
            snapshotScriptStepSchema.extend({
              outputs: outputDeclarationsSchema,
              route: stepRouteSchema.nullable(),
              secrets: z.array(z.string()),
            }),
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) =>
          step.kind === "script" ? { ...step, secrets: [] } : step,
        ),
      }),
    )
    .nextVersion<SnapshotV9>(
      z.object({
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(
          z.discriminatedUnion("kind", [
            snapshotStepV3Schema.extend({
              outputs: outputDeclarationsSchema,
              route: stepRouteSchema.nullable(),
              session: z.enum(STEP_SESSIONS),
            }),
            snapshotScriptStepSchema.extend({
              outputs: outputDeclarationsSchema,
              route: stepRouteSchema.nullable(),
              secrets: z.array(z.string()),
            }),
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) =>
          step.kind === "skill" ? { ...step, session: "new" as const } : step,
        ),
      }),
    )
    .nextVersion<SnapshotV10>(
      z.object({
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(
          z.discriminatedUnion("kind", [
            snapshotStepV3Schema.extend({
              outputs: outputDeclarationsSchema,
              route: stepRouteSchema.nullable(),
              session: z.enum(STEP_SESSIONS),
              foreach: z.string().nullable(),
            }),
            snapshotScriptStepSchema.extend({
              outputs: outputDeclarationsSchema,
              route: stepRouteSchema.nullable(),
              secrets: z.array(z.string()),
              foreach: z.string().nullable(),
            }),
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) => ({ ...step, foreach: null })),
      }),
    )
    .nextVersion<SnapshotV11>(
      z.object({
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(
          z.discriminatedUnion("kind", [
            snapshotStepV3Schema.extend({
              outputs: snapshotOutputsSchema,
              route: stepRouteSchema.nullable(),
              session: z.enum(STEP_SESSIONS),
              foreach: z.string().nullable(),
            }),
            snapshotScriptStepSchema.extend({
              outputs: snapshotOutputsSchema,
              route: stepRouteSchema.nullable(),
              secrets: z.array(z.string()),
              foreach: z.string().nullable(),
            }),
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) => ({
          ...step,
          outputs:
            step.outputs?.map((output) => ({
              ...output,
              refresh: null,
              show: true,
            })) ?? null,
        })),
      }),
    )
    .nextVersion<SnapshotV12>(
      z.object({
        ...snapshotHeadSchema,
        steps: z.array(
          z.discriminatedUnion("kind", [
            skillStepV12Schema,
            scriptStepV12Schema,
            snapshotAskStepSchema,
          ]),
        ),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) => ({ ...step, confirm: false })),
      }),
    )
    .nextVersion<SnapshotV13>(
      z.object({
        ...snapshotHeadSchema,
        steps: z.array(
          z.discriminatedUnion("kind", [
            skillStepV13Schema,
            snapshotScriptStepV2Schema,
            askStepV13Schema,
            snapshotChooseStepSchema,
          ]),
        ),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) => ({ ...step, notify: null })),
      }),
    )
    .nextVersion<SnapshotV14>(
      z.object({
        ...snapshotHeadSchema,
        steps: z.array(snapshotStepV4Schema),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) =>
          step.kind === "skill" ? { ...step, mcp: [] } : step,
        ),
      }),
    )
    .nextVersion<SnapshotV15>(
      z.object({
        ...snapshotHeadSchema,
        steps: z.array(snapshotStepV5Schema),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) =>
          step.kind === "skill" || step.kind === "script"
            ? { ...step, sameStart: null }
            : step,
        ),
      }),
    )
    .nextVersion<SnapshotV16>(
      z.object({
        ...snapshotHeadSchema,
        steps: z.array(snapshotStepV5Schema),
        skills: z.array(z.string()).nullable(),
      }),
      (snapshot) => ({ ...snapshot, skills: null }),
    )
    .nextVersion<SnapshotV17>(
      z.object({
        ...snapshotHeadSchema,
        steps: z.array(snapshotStepV6Schema),
        skills: z.array(z.string()).nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) => {
          if (step.kind !== "skill" && step.kind !== "script") return step;
          const { sameStart, ...rest } = step;
          return { ...rest, variantStep: sameStart };
        }),
      }),
    )
    .nextVersion<SnapshotV18>(
      z.object({
        ...snapshotHeadSchema,
        steps: z.array(snapshotStepSchema),
        skills: z.array(z.string()).nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) =>
          step.kind === "skill" ? { ...step, agent: null } : step,
        ),
      }),
    )
    .nextVersion<SnapshotV19>(snapshotSchemas.v19, (snapshot) => snapshot)
    .nextVersion<SnapshotV20>(snapshotSchemas.v20, (snapshot) => ({
      ...snapshot,
      argumentSecret:
        snapshot.argument !== "" && snapshot.inputs.at(0)?.secret === true,
    }))
    .nextVersion<FlowSnapshot>(snapshotSchemas.v21, (snapshot) => snapshot);
}
