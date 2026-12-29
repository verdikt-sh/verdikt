import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { NotifierToolAggregate } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";
import type { NotifierToolTable } from "@repo/db/sqlite/tables/notifier-tool.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const MUTED_REPOS_JSON = versionedJson(z.array(z.string()));
const EVENTS_JSON = versionedJson(z.record(z.string(), z.boolean()));

export class NotifierToolMapper implements PersistenceMapper<
  NotifierToolAggregate,
  NotifierToolTable
> {
  public toDomain(row: Selectable<NotifierToolTable>): NotifierToolAggregate {
    return new NotifierToolAggregate({
      id: row.name,
      props: {
        sends: row.sends,
        answers: row.answers,
        replies: row.replies,
        mutedRepos: MUTED_REPOS_JSON.parse(row.muted_repos),
        events: EVENTS_JSON.parse(row.events),
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(
    tool: NotifierToolAggregate,
  ): Insertable<NotifierToolTable> {
    const { sends, answers, replies, mutedRepos } = tool.settings;
    return {
      name: tool.name,
      sends,
      answers,
      replies,
      muted_repos: MUTED_REPOS_JSON.stringify([...mutedRepos]),
      events: EVENTS_JSON.stringify({ ...tool.eventChanges }),
      created_at: tool.createdAt,
      updated_at: tool.updatedAt,
    };
  }
}
