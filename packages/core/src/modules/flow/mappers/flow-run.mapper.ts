import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import {
  type VersionedJson,
  versionedJson,
} from "@repo/core/libs/json/versioned-json";
import type {
  FlowEventPayload,
  FlowEventVO,
} from "@repo/core/modules/flow/domain/flow-run/flow-event/flow-event.vo";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import {
  FLOW_LEVELS,
  type FlowRef,
  type FlowSnapshot,
  type FlowSource,
  INPUT_TYPES,
  OUTPUT_TYPES,
  RUN_STATUSES,
  STEP_SESSIONS,
  type SnapshotScriptStep,
  type SnapshotSkillStep,
  TRANSITIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import {
  STEP_INPUT_JSON,
  STEP_OUTPUTS_JSON,
} from "@repo/core/modules/flow/mappers/flow-run-step.mapper";
import {
  SESSION_EFFORTS,
  SESSION_PERMISSION_MODES,
} from "@repo/core/modules/session/session.service";
import type { FlowEventTable } from "@repo/db/sqlite/tables/flow-event.table";
import type { FlowRunStepTable } from "@repo/db/sqlite/tables/flow-run-step.table";
import type { FlowRunTable } from "@repo/db/sqlite/tables/flow-run.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

export interface StoredFlowRun {
  run: Selectable<FlowRunTable>;
  steps: readonly Selectable<FlowRunStepTable>[];
}

const FLOW_REF_JSON = versionedJson<FlowRef>(
  z.object({
    level: z.enum(FLOW_LEVELS),
    repoPath: z.string().nullable(),
    name: z.string(),
  }),
);

const FLOW_SOURCE_JSON = versionedJson<FlowSource>(
  z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("base"),
      ref: z.string(),
      commit: z.string(),
    }),
    z.object({ kind: z.literal("working-tree") }),
  ]),
);

const FLOW_EVENT_PAYLOAD_JSON = versionedJson<FlowEventPayload>(
  z.union([
    z.object({
      stepId: z.string(),
      round: z.number().int(),
      sessionId: z.string().nullable(),
    }),
    z.object({ status: z.enum(RUN_STATUSES) }),
  ]),
);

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
  script: z.object({
    level: z.enum(FLOW_LEVELS),
    root: z.string(),
    path: z.string(),
    fingerprint: z.string(),
    content: z.string(),
  }),
  timeoutMs: z.number().int().positive(),
  transition: z.literal("goes-on"),
});

type SkillStepBeforeSession = Omit<SnapshotSkillStep, "session" | "foreach">;

type ScriptStepBeforeForeach = Omit<SnapshotScriptStep, "foreach">;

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
  steps: (Omit<SnapshotSkillStep, "foreach"> | ScriptStepBeforeForeach)[];
}

const outputDeclarationsSchema = z
  .array(
    z.object({
      key: z.string(),
      type: z.enum(OUTPUT_TYPES),
      required: z.boolean(),
      secret: z.boolean(),
    }),
  )
  .nullable();

const inputValueSchema = z.object({
  name: z.string(),
  value: z.string(),
  type: z.enum(INPUT_TYPES),
  secret: z.boolean(),
});

const routeTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("step"), id: z.string() }),
  z.object({ kind: z.literal("end") }),
  z.object({ kind: z.literal("below") }),
]);

const stepRouteSchema = z.object({
  answer: z.object({ step: z.string(), key: z.string() }).nullable(),
  next: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("jump"), to: routeTargetSchema }),
    z.object({
      kind: z.literal("table"),
      edges: z.array(z.object({ answer: z.string(), to: routeTargetSchema })),
    }),
  ]),
  max: z.number().int().positive().nullable(),
});

const snapshotLaunchSchema = z.object({
  permissionMode: z.enum(SESSION_PERMISSION_MODES),
  fastMode: z.boolean(),
});

export class FlowRunMapper implements PersistenceMapper<
  FlowRunAggregate,
  StoredFlowRun
> {
  readonly #snapshotJson: VersionedJson<FlowSnapshot>;

  public constructor(private readonly stepIds: StepIdDomainService) {
    this.#snapshotJson = this.snapshotJsonOf();
  }

  public toDomain(stored: StoredFlowRun): FlowRunAggregate {
    const { run, steps } = stored;
    return new FlowRunAggregate({
      id: run.id,
      props: {
        taskId: run.task_id,
        ref: FLOW_REF_JSON.parse(run.flow_ref),
        source:
          run.flow_source === null
            ? null
            : FLOW_SOURCE_JSON.parse(run.flow_source),
        snapshot: this.#snapshotJson.parse(run.flow_snapshot),
        status: run.status,
        steps: steps
          .toSorted((a, b) => a.seq - b.seq)
          .map((step) => this.stepOf(step)),
        startedAt: run.started_at,
        endedAt: run.ended_at,
      },
      createdAt: run.created_at,
      updatedAt: run.updated_at,
    });
  }

  public toPersistence(run: FlowRunAggregate): StoredFlowRun {
    return {
      run: {
        id: run.id,
        task_id: run.taskId,
        flow_name: run.snapshot.name,
        flow_ref: FLOW_REF_JSON.stringify(run.ref),
        flow_source:
          run.source === null ? null : FLOW_SOURCE_JSON.stringify(run.source),
        flow_snapshot: this.#snapshotJson.stringify(run.snapshot),
        status: run.status,
        started_at: run.startedAt,
        ended_at: run.endedAt,
        created_at: run.createdAt,
        updated_at: run.updatedAt,
      },
      steps: run.steps.map((step) => ({
        run_id: run.id,
        seq: step.seq,
        step_id: step.stepId,
        round: step.round,
        parent_seq: step.parentSeq,
        session_id: step.sessionId,
        input_json:
          step.items === null && step.item === null
            ? null
            : STEP_INPUT_JSON.stringify({ items: step.items, item: step.item }),
        output_json:
          Object.keys(step.outputs).length === 0
            ? null
            : STEP_OUTPUTS_JSON.stringify(step.outputs),
        status: step.status,
        started_at: step.startedAt,
        ended_at: step.endedAt,
      })),
    };
  }

  public eventRowsOf(run: FlowRunAggregate): Insertable<FlowEventTable>[] {
    return run.pendingEvents.map((event) => this.eventRowOf(run.id, event));
  }

  private snapshotJsonOf(): VersionedJson<FlowSnapshot> {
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
          const ids = this.stepIds.idsOf(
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
      .nextVersion<FlowSnapshot>(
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
      );
  }

  private eventRowOf(
    runId: string,
    event: FlowEventVO,
  ): Insertable<FlowEventTable> {
    const { type, payload } = event.content;
    return {
      id: event.id,
      run_id: runId,
      seq: event.seq,
      type,
      payload_json: FLOW_EVENT_PAYLOAD_JSON.stringify(payload),
      created_at: event.at,
    };
  }

  private stepOf(row: Selectable<FlowRunStepTable>): StepRunEntity {
    return new StepRunEntity({
      id: StepRunEntity.idOf(row.run_id, row.seq),
      props: {
        seq: row.seq,
        stepId: row.step_id,
        round: row.round,
        parentSeq: row.parent_seq,
        sessionId: row.session_id,
        status: row.status,
        outputs:
          row.output_json === null
            ? {}
            : STEP_OUTPUTS_JSON.parse(row.output_json),
        ...(row.input_json === null
          ? { items: null, item: null }
          : STEP_INPUT_JSON.parse(row.input_json)),
        startedAt: row.started_at,
        endedAt: row.ended_at,
      },
      createdAt: row.started_at,
      updatedAt: row.ended_at ?? row.started_at,
    });
  }
}
