import {
  type LabelNameSaveArgs,
  labelNameSaveArgsSchema,
  SYNC_MUTATION_NAMES,
} from "@repo/server-contract/sync.contract";

import { LabelWriting } from "~/sync/domain/mutation/label-writing";

export interface LabelNameSaveMutation {
  name: typeof SYNC_MUTATION_NAMES.LABEL_NAME_SAVE;
  args: LabelNameSaveArgs;
  target: { table: "label_name"; id: string };
  parent: null;
}

function renamesOnePart({ value, toKey, toValue }: LabelNameSaveArgs): boolean {
  return value === null ? toValue === null : toKey === null;
}

export class LabelNameSaveReader {
  readonly #writing = new LabelWriting();

  public read(args: unknown): LabelNameSaveMutation | null {
    const parsed = labelNameSaveArgsSchema.safeParse(args);
    if (!parsed.success || !this.isWritten(parsed.data)) {
      return null;
    }
    return {
      name: SYNC_MUTATION_NAMES.LABEL_NAME_SAVE,
      args: parsed.data,
      target: { table: "label_name", id: parsed.data.id },
      parent: null,
    };
  }

  private isWritten(args: LabelNameSaveArgs): boolean {
    const { key, value, toKey, toValue } = args;
    return (
      renamesOnePart(args) &&
      this.#writing.isKey(key) &&
      (toKey === null || this.#writing.isKey(toKey)) &&
      this.#writing.isValue(value) &&
      this.#writing.isValue(toValue)
    );
  }
}
