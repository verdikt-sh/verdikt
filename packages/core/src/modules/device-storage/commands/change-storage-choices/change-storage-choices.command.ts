import { Command } from "@nestjs/cqrs";
import type { StorageChoicesChange } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";

export interface ChangeStorageChoicesProps {
  change: StorageChoicesChange;
}

export class ChangeStorageChoicesCommand extends Command<void> {
  public constructor(public readonly props: ChangeStorageChoicesProps) {
    super();
  }
}
