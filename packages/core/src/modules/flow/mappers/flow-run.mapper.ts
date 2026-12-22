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
import { FlowRunUnreadableException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import {
  FLOW_LEVELS,
  type FlowRef,
  type FlowSnapshot,
  type FlowSource,
  RUN_STATUSES,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  type FlowReferenceDomainService,
  MASK,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import {
  type MaskWith,
  RunSecretDomainService,
  type RunSecretValue,
} from "@repo/core/modules/flow/domain/services/run-secret/run-secret.domain-service";
import type { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import {
  ITEM_JSON,
  ITEMS_JSON,
  KEPT_RESULTS_JSON,
  MERGE_JSON,
  RECORDED_ANSWER_JSON,
  STEP_INPUT_JSON,
  STEP_OUTPUTS_JSON,
} from "@repo/core/modules/flow/mappers/flow-run-step.mapper";
import { flowSnapshotJson } from "@repo/core/modules/flow/mappers/flow-snapshot.mapper";
import type { FlowEventTable } from "@repo/db/sqlite/tables/flow-event.table";
import type { FlowRunStepTable } from "@repo/db/sqlite/tables/flow-run-step.table";
import type { FlowRunTable } from "@repo/db/sqlite/tables/flow-run.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

export interface StoredFlowRun {
  run: Selectable<FlowRunTable>;
  steps: readonly Selectable<FlowRunStepTable>[];
}

export interface HiddenFlowRun {
  stored: StoredFlowRun;
  secrets: RunSecretValue[];
  originals: Record<string, string>;
}

function columnOf<T>({
  runId,
  column,
  read,
}: {
  runId: string;
  column: string;
  read: () => T;
}): T {
  try {
    return read();
  } catch (error) {
    throw new FlowRunUnreadableException(
      `the flow run ${runId} cannot be read: its ${column} does not parse`,
      {
        ...(error instanceof Error ? { cause: error } : {}),
        metadata: { runId, column },
      },
    );
  }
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

export class FlowRunMapper implements PersistenceMapper<
  FlowRunAggregate,
  StoredFlowRun
> {
  readonly #snapshotJson: VersionedJson<FlowSnapshot>;
  readonly #secrets = new RunSecretDomainService();

  public constructor(
    private readonly stepIds: StepIdDomainService,
    private readonly references: FlowReferenceDomainService,
  ) {
    this.#snapshotJson = flowSnapshotJson(this.stepIds);
  }

  public hidden(run: FlowRunAggregate, maskWith: MaskWith): HiddenFlowRun {
    const { snapshot } = run;
    const originals: Record<string, string> = {};
    const secrets: RunSecretValue[] = [];
    const inputs = snapshot.inputs.map((input) => {
      if (!input.secret || input.value === "" || input.value === MASK) {
        return input;
      }
      originals[`input:${input.name}`] = input.value;
      secrets.push({ name: input.name, value: input.value });
      return { ...input, value: MASK };
    });
    let { argument } = snapshot;
    if (snapshot.argumentSecret && argument !== "" && argument !== MASK) {
      originals.argument = argument;
      secrets.push({
        name: snapshot.inputs.at(0)?.name ?? null,
        value: argument,
      });
      argument = MASK;
    }
    const mask = maskWith(secrets);
    const listsSecret = (stepId: string): boolean =>
      this.references.listsSecret(stepId, snapshot);
    const real = this.toPersistence(run);
    const steps = real.steps.map((row, index) => {
      const step = run.steps[index] ?? null;
      if (step === null) {
        return row;
      }
      const listed = listsSecret(step.stepId);
      const items =
        step.items === null
          ? null
          : step.items.map((one) =>
              this.#secrets.hiddenItem(one, listed ? null : mask),
            );
      const item =
        step.item === null
          ? null
          : {
              index: step.item.index,
              value: this.#secrets.hiddenItem(
                step.item.value,
                listed ? null : mask,
              ),
            };
      if (listed && step.items !== null) {
        originals[`items:${String(step.seq)}`] = ITEMS_JSON.stringify(
          step.items,
        );
      }
      if (listed && step.item !== null) {
        originals[`item:${String(step.seq)}`] = ITEM_JSON.stringify(
          step.item.value,
        );
      }
      return {
        ...row,
        input_json:
          row.input_json === null
            ? null
            : STEP_INPUT_JSON.stringify({
                items,
                item,
                args: step.args === null ? null : mask(step.args),
                keptFrom: step.keptFrom,
              }),
        output_json:
          row.output_json === null
            ? null
            : STEP_OUTPUTS_JSON.stringify(
                this.#secrets.maskedOutputs(step.outputs, mask),
              ),
      };
    });
    const { kept } = run;
    const keptHidden =
      kept === null
        ? null
        : {
            ...kept,
            items: kept.items.map((one) => {
              const listed = listsSecret(kept.stepId);
              if (listed) {
                originals[`kept:${String(one.index)}`] = ITEM_JSON.stringify(
                  one.value,
                );
              }
              return {
                ...one,
                value: this.#secrets.hiddenItem(
                  one.value,
                  listed ? null : mask,
                ),
                outputs: this.#secrets.maskedOutputs(one.outputs, mask),
              };
            }),
          };
    return {
      stored: {
        run: {
          ...real.run,
          flow_snapshot: this.#snapshotJson.stringify({
            ...snapshot,
            argument,
            inputs,
          }),
          kept_results:
            keptHidden === null
              ? null
              : KEPT_RESULTS_JSON.stringify(keptHidden),
        },
        steps,
      },
      secrets,
      originals,
    };
  }

  public toDomain(
    stored: StoredFlowRun,
    originals: Readonly<Record<string, string>> = {},
  ): FlowRunAggregate {
    const { run, steps } = stored;
    const { flow_source: flowSource, kept_results: keptResults } = run;
    const snapshot = columnOf({
      runId: run.id,
      column: "flow_run.flow_snapshot",
      read: () => this.#snapshotJson.parse(run.flow_snapshot),
    });
    const kept =
      keptResults === null
        ? null
        : columnOf({
            runId: run.id,
            column: "flow_run.kept_results",
            read: () => KEPT_RESULTS_JSON.parse(keptResults),
          });
    return new FlowRunAggregate({
      id: run.id,
      props: {
        taskId: run.task_id,
        key: run.run_key,
        parent:
          run.parent_run_id === null || run.parent_seq === null
            ? null
            : { runId: run.parent_run_id, seq: run.parent_seq },
        ref: columnOf({
          runId: run.id,
          column: "flow_run.flow_ref",
          read: () => FLOW_REF_JSON.parse(run.flow_ref),
        }),
        source:
          flowSource === null
            ? null
            : columnOf({
                runId: run.id,
                column: "flow_run.flow_source",
                read: () => FLOW_SOURCE_JSON.parse(flowSource),
              }),
        snapshot: {
          ...snapshot,
          argument:
            snapshot.argumentSecret && snapshot.argument === MASK
              ? (originals.argument ?? MASK)
              : snapshot.argument,
          inputs: snapshot.inputs.map((input) =>
            input.secret && input.value === MASK
              ? { ...input, value: originals[`input:${input.name}`] ?? MASK }
              : input,
          ),
        },
        status: run.status,
        steps: steps
          .toSorted((a, b) => a.seq - b.seq)
          .map((step) => this.stepOf(step, originals)),
        kept:
          kept === null
            ? null
            : {
                ...kept,
                items: kept.items.map((one) => {
                  const original =
                    originals[`kept:${String(one.index)}`] ?? null;
                  return original === null
                    ? one
                    : {
                        ...one,
                        value: this.#secrets.originalOf(ITEM_JSON, {
                          original,
                          stored: one.value,
                        }),
                      };
                }),
              },
        startedAt: run.started_at,
        endedAt: run.ended_at,
        pausedAt: run.paused_at,
        version: run.version,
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
        parent_run_id: run.parent()?.runId ?? null,
        parent_seq: run.parent()?.seq ?? null,
        flow_name: run.snapshot.name,
        flow_ref: FLOW_REF_JSON.stringify(run.ref),
        flow_source:
          run.source === null ? null : FLOW_SOURCE_JSON.stringify(run.source),
        flow_snapshot: this.#snapshotJson.stringify(run.snapshot),
        status: run.status,
        started_at: run.startedAt,
        ended_at: run.endedAt,
        paused_at: run.pausedAt,
        kept_results:
          run.kept === null ? null : KEPT_RESULTS_JSON.stringify(run.kept),
        run_key: run.key,
        created_at: run.createdAt,
        updated_at: run.updatedAt,
        version: run.version + 1,
      },
      steps: run.steps.map((step) => ({
        run_id: run.id,
        seq: step.seq,
        step_id: step.stepId,
        round: step.round,
        parent_seq: step.parentSeq,
        session_id: step.sessionId,
        input_json:
          step.items === null &&
          step.item === null &&
          step.args === null &&
          step.keptFrom === null
            ? null
            : STEP_INPUT_JSON.stringify({
                items: step.items,
                item: step.item,
                args: step.args,
                keptFrom: step.keptFrom,
              }),
        output_json:
          Object.keys(step.outputs).length === 0
            ? null
            : STEP_OUTPUTS_JSON.stringify(step.outputs),
        answer_json:
          step.answer === null
            ? null
            : RECORDED_ANSWER_JSON.stringify(step.answer),
        status: step.status,
        started_at: step.startedAt,
        rerun_at: step.rerunAt,
        ended_at: step.endedAt,
        skipped_at: step.skippedAt,
        notify_failed_at: step.notifyFailedAt,
        budget_reached_at: step.budgetReachedAt,
        failure: step.failure,
        start_commit: step.startCommit,
        merge_json:
          step.merge === null ? null : MERGE_JSON.stringify(step.merge),
        workflow_run_id: step.workflowRunId,
      })),
    };
  }

  public eventRowsOf(run: FlowRunAggregate): Insertable<FlowEventTable>[] {
    return run.pendingEvents.map((event) => this.eventRowOf(run.id, event));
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

  private stepOf(
    row: Selectable<FlowRunStepTable>,
    originals: Readonly<Record<string, string>>,
  ): StepRunEntity {
    const {
      output_json: outputJson,
      input_json: inputJson,
      answer_json: answerJson,
      merge_json: mergeJson,
    } = row;
    const input =
      inputJson === null
        ? { items: null, item: null, args: null, keptFrom: null }
        : columnOf({
            runId: row.run_id,
            column: "flow_run_step.input_json",
            read: () => STEP_INPUT_JSON.parse(inputJson),
          });
    const items = originals[`items:${String(row.seq)}`] ?? null;
    const item = originals[`item:${String(row.seq)}`] ?? null;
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
          outputJson === null
            ? {}
            : columnOf({
                runId: row.run_id,
                column: "flow_run_step.output_json",
                read: () => STEP_OUTPUTS_JSON.parse(outputJson),
              }),
        ...input,
        items:
          items === null || input.items === null
            ? input.items
            : this.#secrets.originalOf(ITEMS_JSON, {
                original: items,
                stored: input.items,
              }),
        item:
          item === null || input.item === null
            ? input.item
            : {
                ...input.item,
                value: this.#secrets.originalOf(ITEM_JSON, {
                  original: item,
                  stored: input.item.value,
                }),
              },
        answer:
          answerJson === null
            ? null
            : columnOf({
                runId: row.run_id,
                column: "flow_run_step.answer_json",
                read: () => RECORDED_ANSWER_JSON.parse(answerJson),
              }),
        notifyFailedAt: row.notify_failed_at,
        budgetReachedAt: row.budget_reached_at,
        failure: row.failure,
        startCommit: row.start_commit,
        merge:
          mergeJson === null
            ? null
            : columnOf({
                runId: row.run_id,
                column: "flow_run_step.merge_json",
                read: () => MERGE_JSON.parse(mergeJson),
              }),
        workflowRunId: row.workflow_run_id ?? null,
        startedAt: row.started_at,
        rerunAt: row.rerun_at ?? null,
        endedAt: row.ended_at,
        skippedAt: row.skipped_at ?? null,
      },
      createdAt: row.started_at,
      updatedAt: row.ended_at ?? row.started_at,
    });
  }
}
