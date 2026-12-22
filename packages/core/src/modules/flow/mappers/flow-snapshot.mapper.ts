import {
  type VersionedJson,
  versionedJson,
} from "@repo/core/libs/json/versioned-json";
import {
  type FlowSnapshot,
  STEP_SESSIONS,
  type SnapshotAskStep,
  type SnapshotChooseStep,
  type SnapshotOutput,
  type SnapshotScriptStep,
  type SnapshotSkillStep,
  type SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import {
  inputValueSchema,
  outputDeclarationsSchema,
  snapshotAskStepSchema,
  snapshotChooseStepSchema,
  snapshotLaunchSchema,
  snapshotNotifySchema,
  snapshotOutputsSchema,
  snapshotScriptStepSchema,
  snapshotStepSchema,
  snapshotStepV1Schema,
  snapshotStepV2Schema,
  snapshotStepV3Schema,
  snapshotStepV4Schema,
  snapshotStepV5Schema,
  stepRouteSchema,
} from "@repo/core/modules/flow/mappers/flow-snapshot-step.mapper";
import { z } from "zod";

type SkillBeforeVariantStep = Omit<SnapshotSkillStep, "variantStep">;

type ScriptBeforeVariantStep = Omit<SnapshotScriptStep, "variantStep">;

type SkillBeforeNotify = Omit<SkillBeforeVariantStep, "notify" | "mcp">;

type ScriptBeforeNotify = Omit<ScriptBeforeVariantStep, "notify">;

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

type LegacyStartStep<Step> = Step extends { variantStep: infer Rules }
  ? Omit<Step, "variantStep"> & { sameStart: Rules }
  : Step;

interface SnapshotV16 extends Omit<FlowSnapshot, "steps"> {
  steps: LegacyStartStep<SnapshotStep>[];
}

type SnapshotV15 = Omit<SnapshotV16, "skills">;

interface SnapshotV5 extends Omit<SnapshotV15, "inputs" | "steps"> {
  steps: (
    | Omit<SkillStepBeforeSession, "outputs" | "route">
    | Omit<ScriptStepBeforeForeach, "outputs" | "route" | "secrets">
  )[];
}

interface SnapshotV6 extends Omit<SnapshotV15, "steps"> {
  steps: (
    | Omit<SkillStepBeforeSession, "route">
    | Omit<ScriptStepBeforeForeach, "route" | "secrets">
  )[];
}

interface SnapshotV7 extends Omit<SnapshotV15, "steps"> {
  steps: (SkillStepBeforeSession | Omit<ScriptStepBeforeForeach, "secrets">)[];
}

interface SnapshotV8 extends Omit<SnapshotV15, "steps"> {
  steps: (SkillStepBeforeSession | ScriptStepBeforeForeach)[];
}

interface SnapshotV9 extends Omit<SnapshotV15, "steps"> {
  steps: (
    | Omit<BeforeRefresh<SkillBeforeConfirm>, "foreach">
    | ScriptStepBeforeForeach
  )[];
}

interface SnapshotV10 extends Omit<SnapshotV15, "steps"> {
  steps: (
    | BeforeRefresh<SkillBeforeConfirm>
    | BeforeRefresh<ScriptBeforeConfirm>
  )[];
}

interface SnapshotV11 extends Omit<SnapshotV15, "steps"> {
  steps: (SkillBeforeConfirm | ScriptBeforeConfirm)[];
}

type SkillBeforeMcp = Omit<SkillBeforeVariantStep, "mcp">;

type SettledStep =
  | SnapshotAskStep
  | SnapshotChooseStep
  | ScriptBeforeVariantStep;

interface SnapshotV13 extends Omit<SnapshotV15, "steps"> {
  steps: (SettledStep | SkillBeforeMcp)[];
}

interface SnapshotV14 extends Omit<SnapshotV15, "steps"> {
  steps: (SettledStep | SkillBeforeVariantStep)[];
}

interface SnapshotV12 extends Omit<SnapshotV15, "steps"> {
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
    .nextVersion<SnapshotV14>(
      z.object({
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(snapshotStepV4Schema),
        launch: snapshotLaunchSchema.nullable(),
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
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(snapshotStepV5Schema),
        launch: snapshotLaunchSchema.nullable(),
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
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(snapshotStepV5Schema),
        launch: snapshotLaunchSchema.nullable(),
        skills: z.array(z.string()).nullable(),
      }),
      (snapshot) => ({ ...snapshot, skills: null }),
    )
    .nextVersion<FlowSnapshot>(
      z.object({
        name: z.string(),
        argument: z.string(),
        inputs: z.array(inputValueSchema),
        steps: z.array(snapshotStepSchema),
        launch: snapshotLaunchSchema.nullable(),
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
    );
}
