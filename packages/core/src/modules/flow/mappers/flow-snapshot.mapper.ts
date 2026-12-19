import {
  type VersionedJson,
  versionedJson,
} from "@repo/core/libs/json/versioned-json";
import {
  type FlowSnapshot,
  STEP_SESSIONS,
  type SnapshotAskStep,
  type SnapshotOutput,
  type SnapshotScriptStep,
  type SnapshotSkillStep,
  type SnapshotStep,
  TRANSITIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import {
  frozenMcpServerSchema,
  frozenScriptSchema,
  inputValueSchema,
  outputDeclarationsSchema,
  snapshotAskStepSchema,
  snapshotChooseStepSchema,
  snapshotLaunchSchema,
  snapshotNotifySchema,
  snapshotOutputsSchema,
  stepRouteSchema,
} from "@repo/core/modules/flow/mappers/flow-snapshot-step.mapper";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import { z } from "zod";

const snapshotStepV1Schema = z.object({
  skill: z.string(),
  transition: z.enum(TRANSITIONS),
  model: z.string(),
  effort: z.enum(SESSION_EFFORTS),
});

const snapshotStepV2Schema = snapshotStepV1Schema.extend({
  args: z.string().nullable(),
});

const snapshotStepV3Schema = snapshotStepV2Schema.extend({
  kind: z.literal("skill"),
  id: z.string(),
});

const snapshotScriptStepSchema = z.object({
  kind: z.literal("script"),
  id: z.string(),
  script: frozenScriptSchema,
  timeoutMs: z.number().int().positive(),
  transition: z.literal("goes-on"),
});

type SkillBeforeNotify = Omit<SnapshotSkillStep, "notify" | "mcp">;

type ScriptBeforeNotify = Omit<SnapshotScriptStep, "notify">;

type SkillBeforeConfirm = Omit<SkillBeforeNotify, "confirm">;

type ScriptBeforeConfirm = Omit<ScriptBeforeNotify, "confirm">;

type OutputBeforeRefresh = Omit<SnapshotOutput, "refresh" | "show">;

type BeforeRefresh<Step extends { outputs: unknown }> = Omit<
  Step,
  "outputs"
> & {
  outputs: OutputBeforeRefresh[] | null;
};

type SkillStepBeforeSession = Omit<
  BeforeRefresh<SkillBeforeConfirm>,
  "session" | "foreach"
>;

type ScriptStepBeforeForeach = Omit<
  BeforeRefresh<ScriptBeforeConfirm>,
  "foreach"
>;

interface SnapshotV5 extends Omit<FlowSnapshot, "inputs" | "steps"> {
  steps: (
    | Omit<SkillStepBeforeSession, "outputs" | "route">
    | Omit<ScriptStepBeforeForeach, "outputs" | "route" | "secrets">
  )[];
}

interface SnapshotV6 extends Omit<FlowSnapshot, "steps"> {
  steps: (
    | Omit<SkillStepBeforeSession, "route">
    | Omit<ScriptStepBeforeForeach, "route" | "secrets">
  )[];
}

interface SnapshotV7 extends Omit<FlowSnapshot, "steps"> {
  steps: (SkillStepBeforeSession | Omit<ScriptStepBeforeForeach, "secrets">)[];
}

interface SnapshotV8 extends Omit<FlowSnapshot, "steps"> {
  steps: (SkillStepBeforeSession | ScriptStepBeforeForeach)[];
}

interface SnapshotV9 extends Omit<FlowSnapshot, "steps"> {
  steps: (
    | Omit<BeforeRefresh<SkillBeforeConfirm>, "foreach">
    | ScriptStepBeforeForeach
  )[];
}

interface SnapshotV10 extends Omit<FlowSnapshot, "steps"> {
  steps: (
    | BeforeRefresh<SkillBeforeConfirm>
    | BeforeRefresh<ScriptBeforeConfirm>
  )[];
}

interface SnapshotV11 extends Omit<FlowSnapshot, "steps"> {
  steps: (SkillBeforeConfirm | ScriptBeforeConfirm)[];
}

type SkillBeforeMcp = Omit<SnapshotSkillStep, "mcp">;

interface SnapshotV13 extends Omit<FlowSnapshot, "steps"> {
  steps: (Exclude<SnapshotStep, SnapshotSkillStep> | SkillBeforeMcp)[];
}

interface SnapshotV12 extends Omit<FlowSnapshot, "steps"> {
  steps: (
    | SkillBeforeNotify
    | ScriptBeforeNotify
    | Omit<SnapshotAskStep, "notify">
  )[];
}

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
              confirm: z.boolean(),
            }),
            snapshotScriptStepSchema.extend({
              outputs: snapshotOutputsSchema,
              route: stepRouteSchema.nullable(),
              secrets: z.array(z.string()),
              foreach: z.string().nullable(),
              confirm: z.boolean(),
            }),
            snapshotAskStepSchema,
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) => ({ ...step, confirm: false })),
      }),
    )
    .nextVersion<SnapshotV13>(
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
              confirm: z.boolean(),
              notify: snapshotNotifySchema,
            }),
            snapshotScriptStepSchema.extend({
              outputs: snapshotOutputsSchema,
              route: stepRouteSchema.nullable(),
              secrets: z.array(z.string()),
              foreach: z.string().nullable(),
              confirm: z.boolean(),
              notify: snapshotNotifySchema,
            }),
            snapshotAskStepSchema.extend({ notify: snapshotNotifySchema }),
            snapshotChooseStepSchema,
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) => ({ ...step, notify: null })),
      }),
    )
    .nextVersion<FlowSnapshot>(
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
              confirm: z.boolean(),
              notify: snapshotNotifySchema,
              mcp: z.array(frozenMcpServerSchema),
            }),
            snapshotScriptStepSchema.extend({
              outputs: snapshotOutputsSchema,
              route: stepRouteSchema.nullable(),
              secrets: z.array(z.string()),
              foreach: z.string().nullable(),
              confirm: z.boolean(),
              notify: snapshotNotifySchema,
            }),
            snapshotAskStepSchema.extend({ notify: snapshotNotifySchema }),
            snapshotChooseStepSchema,
          ]),
        ),
        launch: snapshotLaunchSchema.nullable(),
      }),
      (snapshot) => ({
        ...snapshot,
        steps: snapshot.steps.map((step) =>
          step.kind === "skill" ? { ...step, mcp: [] } : step,
        ),
      }),
    );
}
