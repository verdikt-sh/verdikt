import { createHash } from "node:crypto";

import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { CostEntryAggregate } from "@repo/core/modules/cost/domain/cost-entry/cost-entry.aggregate";
import {
  PERSONAL_FLOW,
  PERSONAL_SKILL,
  PERSONAL_STEP,
} from "@repo/core/modules/cost/domain/cost-place/cost-place.catalog";
import type {
  CostPlace,
  CostSkill,
  CostStep,
} from "@repo/core/modules/cost/domain/cost-place/cost-place.types";
import type { CostEntryTable } from "@repo/db/sqlite/tables/cost-entry.table";
import type { CostPlaceTable } from "@repo/db/sqlite/tables/cost-place.table";
import type { Insertable, Selectable } from "kysely";

const KEY_CHARS = 32;

export interface PlacedCostEntryTable
  extends
    Omit<CostEntryTable, "place_id">,
    Omit<CostPlaceTable, "id" | "received"> {}

function keyOf({
  taskId,
  sessionId,
  step,
  skill,
  agent,
  model,
}: CostPlace): string {
  const parts = [
    taskId,
    sessionId,
    step?.runId,
    step?.seq,
    step?.attempt,
    step?.flow,
    step?.flowPersonal,
    step?.name,
    skill?.name,
    skill?.personal,
    agent,
    model,
  ];
  return createHash("sha256")
    .update(parts.map((part) => String(part ?? "")).join("\n"))
    .digest("hex")
    .slice(0, KEY_CHARS);
}

export function stepOf(
  row: Pick<
    Selectable<CostPlaceTable>,
    "attempt" | "flow" | "flow_personal" | "run_id" | "step" | "step_seq"
  >,
): CostStep | null {
  const { run_id, step_seq, attempt } = row;
  const flow = row.flow ?? (row.flow_personal ? PERSONAL_FLOW : null);
  const step = row.step ?? (row.flow_personal ? PERSONAL_STEP : null);
  return run_id === null ||
    step_seq === null ||
    attempt === null ||
    flow === null ||
    step === null
    ? null
    : {
        runId: run_id,
        seq: step_seq,
        attempt,
        flow,
        flowPersonal: row.flow_personal,
        name: step,
      };
}

export function skillOf(
  row: Pick<Selectable<CostPlaceTable>, "skill" | "skill_personal">,
): CostSkill | null {
  const name = row.skill ?? (row.skill_personal ? PERSONAL_SKILL : null);
  return name === null ? null : { name, personal: row.skill_personal };
}

export function placeRowOf(
  row: Selectable<PlacedCostEntryTable>,
): Insertable<CostPlaceTable> & Pick<PlacedCostEntryTable, "key"> {
  return {
    key: row.key,
    org_id: row.org_id,
    member_id: row.member_id,
    task_id: row.task_id,
    session_id: row.session_id,
    run_id: row.run_id,
    step_seq: row.step_seq,
    attempt: row.attempt,
    flow: row.flow,
    flow_personal: row.flow_personal,
    step: row.step,
    skill: row.skill,
    skill_personal: row.skill_personal,
    agent: row.agent,
    model: row.model,
  };
}

export function entryRowOf(
  row: Selectable<PlacedCostEntryTable>,
  placeId: number,
): Insertable<CostEntryTable> {
  return {
    id: row.id,
    place_id: placeId,
    session_id: row.session_id,
    slot_at: row.slot_at,
    at: row.at,
    input_tokens: row.input_tokens,
    cache_read_tokens: row.cache_read_tokens,
    cache_write_short_tokens: row.cache_write_short_tokens,
    cache_write_long_tokens: row.cache_write_long_tokens,
    output_tokens: row.output_tokens,
    web_searches: row.web_searches,
    prompt_tokens: row.prompt_tokens,
    speed: row.speed,
    region: row.region,
    subagent: row.subagent,
    usd_nanos: row.usd_nanos,
  };
}

export class CostEntryMapper implements PersistenceMapper<
  CostEntryAggregate,
  PlacedCostEntryTable
> {
  public toDomain(row: Selectable<PlacedCostEntryTable>): CostEntryAggregate {
    return new CostEntryAggregate({
      id: row.id,
      props: {
        place: {
          owner: { orgId: row.org_id, memberId: row.member_id },
          taskId: row.task_id,
          sessionId: row.session_id,
          step: stepOf(row),
          skill: skillOf(row),
          agent: row.agent,
          model: row.model,
        },
        at: row.at,
        counted: {
          tokens: {
            input: row.input_tokens,
            cacheRead: row.cache_read_tokens,
            cacheWriteShort: row.cache_write_short_tokens,
            cacheWriteLong: row.cache_write_long_tokens,
            output: row.output_tokens,
          },
          promptTokens: row.prompt_tokens,
          webSearches: row.web_searches,
          speed: row.speed,
          region: row.region,
          subagent: row.subagent,
        },
        usdNanos: row.usd_nanos,
      },
      createdAt: row.at,
      updatedAt: row.at,
    });
  }

  public toPersistence(
    entry: CostEntryAggregate,
  ): Selectable<PlacedCostEntryTable> {
    const { place } = entry;
    const { owner, step, skill } = place;
    const { tokens, ...counted } = entry.counted;
    return {
      id: entry.id,
      key: keyOf(place),
      org_id: owner.orgId,
      member_id: owner.memberId,
      task_id: place.taskId,
      session_id: place.sessionId,
      run_id: step?.runId ?? null,
      step_seq: step?.seq ?? null,
      attempt: step?.attempt ?? null,
      flow: step?.flow ?? null,
      flow_personal: step?.flowPersonal === true,
      step: step?.name ?? null,
      skill: skill?.name ?? null,
      skill_personal: skill?.personal === true,
      agent: place.agent,
      model: place.model,
      slot_at: entry.slotAt,
      at: entry.at,
      input_tokens: tokens.input,
      cache_read_tokens: tokens.cacheRead,
      cache_write_short_tokens: tokens.cacheWriteShort,
      cache_write_long_tokens: tokens.cacheWriteLong,
      output_tokens: tokens.output,
      web_searches: counted.webSearches,
      prompt_tokens: counted.promptTokens,
      speed: counted.speed,
      region: counted.region,
      subagent: counted.subagent,
      usd_nanos: entry.usdNanos,
    };
  }
}
