import { type RawBuilder, sql, type SqlBool } from "kysely";

import type {
  ConversationPrune,
  LeavingCopy,
} from "~/conversations/database/conversation-pruning.repository.port";
import { ofArchivedTask } from "~/libs/postgres/archived-tasks";
import { leaving } from "~/libs/postgres/leaving-rows.repository";
import { textArray } from "~/libs/postgres/text-array";

export interface LeavingCopyRow {
  copy_id: string;
  main_id: string;
  is_moved: boolean;
  dated: string;
  newer_bytes: string;
  through_seq: number | null;
  bytes: string;
}

export interface LeavingChunkRow {
  copy_id: string;
  seq: number;
  hash: string;
  size: number;
  is_by_policy: boolean;
}

const LARGEST_SEQ = 2_147_483_647;

function datedCopies(organizationId: string): RawBuilder<unknown> {
  return sql`
    select
      part.id,
      part.task_id,
      part.stored_bytes,
      coalesce(main.moved_at, part.moved_at) is not null as is_moved,
      coalesce(main.updated_at, part.updated_at) as updated_at,
      coalesce(part.side_of, part.id) as main_id,
      part.side_of is not null as is_side
    from conversation_copy part
    left join conversation_copy main on main.id = part.side_of
    where part.org_id = ${organizationId} and part.stored_bytes > 0`;
}

export function leavingCopies({
  organizationId,
  newestCopyId,
  ...prune
}: ConversationPrune): RawBuilder<LeavingCopyRow> {
  const isNewest = sql`(main_id is not distinct from ${newestCopyId}::text)`;
  const leavingPast = (newerBytes: RawBuilder<unknown>): RawBuilder<SqlBool> =>
    leaving({
      ...prune,
      date: sql`dated`,
      newerBytes,
      archived: sql<SqlBool>`archived`,
    });
  return sql`
    select
      id as copy_id,
      main_id,
      is_moved,
      dated::text as dated,
      newer_bytes::text as newer_bytes,
      cut.through_seq,
      case when is_whole then stored_bytes else cut.bytes end as bytes
    from (
      select sized.*, ${leavingPast(sql`newer_copies`)} as is_whole
      from (
        select
          ranked.*,
          newer_copies + case when archived then 0 else stored_bytes end
            as newer_bytes
        from (
          select
            id,
            main_id,
            is_moved,
            is_side,
            stored_bytes,
            updated_at as dated,
            archived,
            coalesce(sum(stored_bytes) filter (where not archived) over (
              order by
                ${isNewest} desc,
                updated_at desc,
                main_id desc,
                is_side,
                id desc
              rows between unbounded preceding and 1 preceding
            ), 0) as newer_copies
          from (
            select
              dated_copy.*,
              ${ofArchivedTask(sql`task_id`, prune.limits.archivedBefore)}
                as archived
            from (${datedCopies(organizationId)}) dated_copy
          ) known
        ) ranked
      ) sized
      where ${leavingPast(sql`newer_bytes`)}
    ) copy
    left join lateral (
      select max(seq) as through_seq, sum(stored_size) as bytes
      from (
        select
          seq,
          stored_size,
          sum(stored_size) over (
            order by seq desc rows unbounded preceding
          ) as newer_chunks
        from conversation_chunk
        where copy_id = copy.id and not copy.is_whole
      ) chunk
      where ${leavingPast(sql`copy.newer_copies + newer_chunks`)}
    ) cut on true
    where is_whole or cut.through_seq is not null
    order by ${isNewest}, copy.dated, main_id, is_side desc, id`;
}

export function chunksStillLeaving(
  { organizationId, newestCopyId: _, ...prune }: ConversationPrune,
  { copies, locked }: { copies: readonly LeavingCopy[]; locked: string[] },
): RawBuilder<LeavingChunkRow> {
  const leavingPast = (newerBytes: RawBuilder<unknown>): RawBuilder<SqlBool> =>
    leaving({
      ...prune,
      date: sql`copy.updated_at`,
      newerBytes,
      archived: ofArchivedTask(sql`copy.task_id`, prune.limits.archivedBefore),
    });
  return sql`
    select
      chunk.copy_id,
      chunk.seq,
      chunk.hash,
      chunk.stored_size as size,
      copy.is_by_policy
    from (
      select
        asked.*,
        ${leavingPast(sql`0`)} as is_by_policy
      from unnest(
        ${textArray(copies.map(({ copyId }) => copyId))},
        ${textArray(copies.map(({ dated }) => dated))}::timestamptz[],
        ${textArray(copies.map(({ newerBytes }) => newerBytes))}::numeric[],
        ${textArray(copies.map(({ throughSeq }) => String(throughSeq ?? LARGEST_SEQ)))}::integer[]
      ) with ordinality
        as asked(asked_id, asked_dated, asked_newer_bytes, through_seq, place)
      join (${datedCopies(organizationId)}) copy on copy.id = asked_id
      where asked_id = any(${textArray(locked)})
        and ${leavingPast(sql`
          case when copy.updated_at = asked_dated then asked_newer_bytes else 0 end`)}
    ) copy
    join conversation_chunk chunk
      on chunk.copy_id = copy.asked_id and chunk.seq <= copy.through_seq
    order by copy.place, chunk.seq`;
}
