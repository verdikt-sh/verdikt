import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import type { SyncOrganisationRepositoryPort } from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import {
  SYNC_DB,
  type SyncDb,
} from "@repo/core/modules/sync/database/sync.tables";
import { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import { SyncOrganisationMapper } from "@repo/core/modules/sync/mappers/sync-organisation.mapper";

@Injectable()
export class SyncOrganisationRepository implements SyncOrganisationRepositoryPort {
  readonly #mapper = new SyncOrganisationMapper();

  public constructor(@Inject(SYNC_DB) private readonly db: SyncDb) {}

  public async findAll(): Promise<SyncOrganisationAggregate[]> {
    const rows = await this.db
      .selectFrom("sync_organisation")
      .selectAll()
      .orderBy("org_id")
      .orderBy("owner")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findAttached(): Promise<SyncOrganisationAggregate[]> {
    const rows = await this.db
      .selectFrom("sync_organisation")
      .selectAll()
      .where("attached", "=", true)
      .where("leaving_at", "is", null)
      .orderBy("org_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findAttachedTo(
    orgId: string,
  ): Promise<SyncOrganisationAggregate | null> {
    const row = await this.db
      .selectFrom("sync_organisation")
      .selectAll()
      .where("attached", "=", true)
      .where("leaving_at", "is", null)
      .where("org_id", "=", orgId)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async find({
    orgId,
    owner,
  }: WriteIdentity): Promise<SyncOrganisationAggregate | null> {
    const row = await this.db
      .selectFrom("sync_organisation")
      .selectAll()
      .where("org_id", "=", orgId)
      .where("owner", "=", owner)
      .where("leaving_at", "is", null)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findLeaving(): Promise<SyncOrganisationAggregate[]> {
    const rows = await this.db
      .selectFrom("sync_organisation")
      .selectAll()
      .where("leaving_at", "is not", null)
      .orderBy("leaving_at")
      .orderBy("org_id")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async findOfOrganisation(
    orgId: string,
  ): Promise<SyncOrganisationAggregate[]> {
    const rows = await this.db
      .selectFrom("sync_organisation")
      .selectAll()
      .where("org_id", "=", orgId)
      .orderBy("owner")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(
    id: AggregateID,
  ): Promise<SyncOrganisationAggregate | null> {
    const row = await this.db
      .selectFrom("sync_organisation")
      .selectAll()
      .where("client_id", "=", id)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async save(
    organisations:
      | SyncOrganisationAggregate
      | readonly SyncOrganisationAggregate[],
  ): Promise<void> {
    const rows = (
      organisations instanceof SyncOrganisationAggregate
        ? [organisations]
        : organisations
    ).map((organisation) => this.#mapper.toPersistence(organisation));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("sync_organisation")
        .values(rows)
        .onConflict((conflict) =>
          conflict
            .columns(["org_id", "owner"])
            .doUpdateSet((update) => ({
              client_id: update.ref("excluded.client_id"),
              attached: update.ref("excluded.attached"),
              stage: update.ref("excluded.stage"),
              upload_phase: update.ref("excluded.upload_phase"),
              upload_updated_at: update.ref("excluded.upload_updated_at"),
              upload_id: update.ref("excluded.upload_id"),
              upload_json: update.ref("excluded.upload_json"),
              last_mutation_id: update.ref("excluded.last_mutation_id"),
              cursor: update.ref("excluded.cursor"),
              last_synced_at: update.ref("excluded.last_synced_at"),
              detached_at: update.ref("excluded.detached_at"),
              leaving_at: update.ref("excluded.leaving_at"),
              updated_at: update.ref("excluded.updated_at"),
            }))
            .where("sync_organisation.leaving_at", "is", null),
        )
        .execute();
    });
  }

  public async delete(
    organisation: SyncOrganisationAggregate,
  ): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("sync_organisation")
          .where("client_id", "=", organisation.clientId)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }
}
