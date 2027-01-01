import { Inject, Injectable } from "@nestjs/common";
import { readList } from "@repo/core/libs/async/read-list";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";

@Injectable()
export class MemberMirrorService {
  public constructor(@Inject(TEAM_DB) private readonly db: TeamDb) {}

  public async organisations(): Promise<string[]> {
    const rows = await this.db
      .selectFrom("member_task")
      .select("org_id")
      .distinct()
      .execute();
    return rows.map(({ org_id }) => org_id);
  }

  public async liveTaskIds(): Promise<string[]> {
    const rows = await this.db
      .selectFrom("member_task")
      .select("id")
      .where("archived_at", "is", null)
      .execute();
    return rows.map(({ id }) => id);
  }

  public async findReleased(
    documentIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const rows = await readList(documentIds, (asked) =>
      this.db
        .selectFrom("member_document_released")
        .select("document_id")
        .where("document_id", "in", asked)
        .execute(),
    );
    return new Set(rows.map(({ document_id }) => document_id));
  }

  public async forgetReleased(): Promise<void> {
    await this.db
      .deleteFrom("member_document_released")
      .where("document_id", "not in", (query) =>
        query.selectFrom("member_document").select("member_document.id"),
      )
      .execute();
  }
}
