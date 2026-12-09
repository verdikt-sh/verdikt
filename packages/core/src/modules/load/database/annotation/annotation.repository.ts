import { Inject, Injectable } from "@nestjs/common";
import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { AnnotationRepositoryPort } from "@repo/core/modules/load/database/annotation/annotation.repository.port";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import {
  ANNOTATION_KINDS,
  AnnotationAggregate,
} from "@repo/core/modules/load/domain/annotation/annotation.aggregate";
import { AnnotationMapper } from "@repo/core/modules/load/mappers/annotation.mapper";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

@Injectable()
export class AnnotationRepository implements AnnotationRepositoryPort {
  readonly #mapper = new AnnotationMapper((error, annotationId) => {
    this.logger.warn("a machine annotation could not be read", {
      annotationId,
      err: error,
    });
  });

  public constructor(
    @Inject(LOAD_DB) private readonly db: LoadDb,
    private readonly logger: LoggingService,
  ) {}

  public async findAll(): Promise<AnnotationAggregate[]> {
    const rows = await this.db
      .selectFrom("load_annotation")
      .selectAll()
      .where("kind", "in", ANNOTATION_KINDS)
      .orderBy("at")
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async getById(id: AggregateID): Promise<AnnotationAggregate | null> {
    const row = await this.db
      .selectFrom("load_annotation")
      .selectAll()
      .where("id", "=", id)
      .where("kind", "in", ANNOTATION_KINDS)
      .executeTakeFirst();
    return row === undefined ? null : this.#mapper.toDomain(row);
  }

  public async findInEffect(
    start: Date,
    end: Date,
  ): Promise<AnnotationAggregate[]> {
    const rows = await this.db
      .selectFrom("load_annotation as a")
      .selectAll("a")
      .where("a.kind", "in", ANNOTATION_KINDS)
      .where("a.at", "<", end)
      .where((eb) =>
        eb.or([
          eb("a.at", ">=", start),
          eb(
            "a.at",
            "=",
            eb
              .selectFrom("load_annotation as b")
              .select((inner) => inner.fn.max("b.at").as("at"))
              .whereRef("b.kind", "=", "a.kind")
              .whereRef("b.task_id", "is", "a.task_id")
              .where("b.at", "<", start),
          ),
        ]),
      )
      .execute();
    return rows.map((row) => this.#mapper.toDomain(row));
  }

  public async save(
    annotations: AnnotationAggregate | readonly AnnotationAggregate[],
  ): Promise<void> {
    const rows = (
      annotations instanceof AnnotationAggregate ? [annotations] : annotations
    ).map((annotation) => this.#mapper.toPersistence(annotation));
    if (rows.length === 0) {
      return;
    }
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("load_annotation")
        .values(rows)
        .onConflict((conflict) => conflict.column("id").doNothing())
        .execute();
    });
  }

  public async delete(annotation: AnnotationAggregate): Promise<boolean> {
    const result = await this.db
      .transaction()
      .execute(async (trx) =>
        trx
          .deleteFrom("load_annotation")
          .where("id", "=", annotation.id)
          .executeTakeFirst(),
      );
    return result.numDeletedRows > 0n;
  }

  public async deleteBefore(before: Date): Promise<void> {
    await this.db
      .deleteFrom("load_annotation")
      .where("at", "<", before)
      .execute();
  }
}
