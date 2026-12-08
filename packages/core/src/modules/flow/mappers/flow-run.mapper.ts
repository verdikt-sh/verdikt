import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import {
  FLOW_LEVELS,
  type FlowRef,
  type FlowSnapshot,
  TRANSITIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import type { FlowRunTable } from "@repo/db/sqlite/tables/flow-run.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const FLOW_REF_JSON = versionedJson<FlowRef>(
  z.object({
    level: z.enum(FLOW_LEVELS),
    repoPath: z.string().nullable(),
    name: z.string(),
  }),
);

const snapshotStepV1Schema = z.object({
  skill: z.string(),
  transition: z.enum(TRANSITIONS),
  model: z.string(),
  effort: z.enum(SESSION_EFFORTS),
});

const FLOW_SNAPSHOT_JSON = versionedJson(
  z.object({
    name: z.string(),
    argument: z.string(),
    steps: z.array(snapshotStepV1Schema),
  }),
).nextVersion<FlowSnapshot>(
  z.object({
    name: z.string(),
    argument: z.string(),
    steps: z.array(
      snapshotStepV1Schema.extend({ args: z.string().nullable() }),
    ),
  }),
  (snapshot) => ({
    ...snapshot,
    steps: snapshot.steps.map((step) => ({ ...step, args: null })),
  }),
);

export class FlowRunMapper implements PersistenceMapper<
  FlowRunAggregate,
  FlowRunTable
> {
  public toDomain(row: Selectable<FlowRunTable>): FlowRunAggregate {
    return new FlowRunAggregate({
      id: row.session_id,
      props: {
        ref: FLOW_REF_JSON.parse(row.flow_ref),
        snapshot: FLOW_SNAPSHOT_JSON.parse(row.flow_snapshot),
        stepIndex: row.step_index,
        nextSessionId: row.next_session_id,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(run: FlowRunAggregate): Insertable<FlowRunTable> {
    return {
      session_id: run.sessionId,
      flow_ref: FLOW_REF_JSON.stringify(run.ref),
      flow_snapshot: FLOW_SNAPSHOT_JSON.stringify(run.snapshot),
      step_index: run.stepIndex,
      next_session_id: run.nextSessionId,
      created_at: run.createdAt,
      updated_at: run.updatedAt,
    };
  }
}
