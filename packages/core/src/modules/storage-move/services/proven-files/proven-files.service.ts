import { Inject, Injectable } from "@nestjs/common";
import {
  STORAGE_MOVE_DB,
  type StorageMoveDb,
} from "@repo/core/modules/storage-move/database/storage-move.tables";
import type { ProvenFile } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import { StorageMoveMapper } from "@repo/core/modules/storage-move/mappers/storage-move.mapper";

@Injectable()
export class ProvenFilesService {
  readonly #mapper = new StorageMoveMapper();

  public constructor(
    @Inject(STORAGE_MOVE_DB) private readonly db: StorageMoveDb,
  ) {}

  public async keep(
    moveId: string,
    files: readonly ProvenFile[],
  ): Promise<void> {
    const files_json = this.#mapper.filesToPersistence(files);
    await this.db
      .insertInto("storage_move_proof")
      .values({ move_id: moveId, files_json })
      .onConflict((conflict) =>
        conflict.column("move_id").doUpdateSet({ files_json }),
      )
      .execute();
  }

  public async of(moveId: string): Promise<readonly ProvenFile[] | null> {
    const row = await this.db
      .selectFrom("storage_move_proof")
      .select("files_json")
      .where("move_id", "=", moveId)
      .executeTakeFirst();
    return row === undefined
      ? null
      : this.#mapper.filesToDomain(row.files_json);
  }
}
