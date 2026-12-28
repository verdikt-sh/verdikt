import {
  LABEL_NAMES_REPOSITORY,
  type LabelNamesRepositoryPort,
} from "@repo/core/modules/label/database/label-names/label-names.repository.port";
import {
  LABEL_SET_REPOSITORY,
  type LabelSetRepositoryPort,
} from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import { LabelNamesMapper } from "@repo/core/modules/label/mappers/label-names.mapper";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import type { WriteContext } from "@repo/core/test-utils/sync-outbox-writers";

async function writeLabel(
  { bed, outbox, index, writer }: WriteContext,
  value: string,
): Promise<string> {
  await outbox.open(writer.orgId);
  const sets = bed.module.get<symbol, LabelSetRepositoryPort>(
    LABEL_SET_REPOSITORY,
    { strict: false },
  );
  const taskId = documentTaskId(index);
  const at = bed.clock.now();
  const labels =
    (await sets.getById(taskId)) ??
    LabelSetAggregate.empty({ taskId, orgId: writer.orgId, at });
  labels.change({
    author: { origin: "hand", name: null },
    set: [{ key: "client", value }],
    remove: [],
    by: writer.owner,
    at,
    names: LabelNamesAggregate.empty(writer.orgId),
  });
  await sets.save(labels);
  return taskId;
}

export function writeSyncedLabel(context: WriteContext): Promise<string> {
  return writeLabel(context, "Acme");
}

export function labelRenamer(): (context: WriteContext) => Promise<void> {
  let renames = 0;
  return async (context) => {
    renames += 1;
    await writeLabel(context, `Acme ${String(renames)}`);
  };
}

function nameOf(
  { index, writer, bed }: WriteContext,
  value: string,
): { id: string; names: LabelNamesAggregate } {
  const names = LabelNamesAggregate.empty(writer.orgId);
  names.receive([
    {
      key: "client",
      value,
      toKey: null,
      toValue: `Nova ${String(index)}`,
      hiddenBefore: null,
      namedAt: bed.clock.now(),
      namedBy: writer.owner,
      deleted: false,
    },
  ]);
  const [row] = new LabelNamesMapper().toPersistence(names).names;
  return { id: row?.id ?? "", names };
}

export async function nameLabel(context: WriteContext): Promise<string> {
  const { bed, outbox, index, writer } = context;
  await outbox.open(writer.orgId);
  const inOrderOfId = Array.from({ length: 10 }, (_, value) =>
    nameOf(context, `Acme ${String(value)}`),
  ).toSorted((one, other) => (one.id < other.id ? -1 : 1));
  const named = inOrderOfId[index];
  if (named === undefined) {
    throw new Error(`no label to name at ${String(index)}`);
  }
  await bed.module
    .get<symbol, LabelNamesRepositoryPort>(LABEL_NAMES_REPOSITORY, {
      strict: false,
    })
    .save(named.names);
  return named.id;
}
