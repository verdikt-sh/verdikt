import { Injectable } from "@nestjs/common";
import type { LabelName } from "@repo/core/modules/label/domain/label-names/label-names.types";
import type { LabelledTaskRow } from "@repo/core/modules/label/domain/label-set/label-set.types";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";
import { LabelRenameService } from "@repo/core/modules/label/services/label-rename/label-rename.service";
import { LABEL_ORIGINS } from "@repo/sdk/label";
import { z } from "zod";

type RemoteRow = Readonly<Record<string, unknown>>;

export interface ReceivedLabelRows {
  orgId: string;
  tasks: readonly RemoteRow[];
  names: readonly RemoteRow[];
  resending: boolean;
}

const instant = z.iso.datetime().transform((text) => new Date(text));

const labelledTaskSchema = z.object({
  id: z.string(),
  labels: z.array(
    z
      .object({
        key: z.string(),
        value: z.string().nullable(),
        originKind: z.enum(LABEL_ORIGINS).catch("hand"),
        originName: z.string().nullable(),
        setBy: z.string(),
        setAt: instant,
      })
      .transform(({ originKind, ...label }) => ({
        ...label,
        origin: originKind,
      })),
  ),
});

const labelNameSchema = z.object({
  owner: z.string(),
  key: z.string(),
  value: z.string().nullable(),
  toKey: z.string().nullable(),
  toValue: z.string().nullable(),
  hiddenBefore: instant.nullable(),
  updatedAt: instant,
  deletedAt: instant.nullable(),
});

function labelledTaskIn(row: RemoteRow): LabelledTaskRow | null {
  const read = labelledTaskSchema.safeParse(row);
  return read.success
    ? { taskId: read.data.id, labels: read.data.labels }
    : null;
}

function labelNameIn(row: RemoteRow): LabelName | null {
  const read = labelNameSchema.safeParse(row);
  if (!read.success) {
    return null;
  }
  const { owner, updatedAt, deletedAt, ...name } = read.data;
  return {
    ...name,
    namedAt: updatedAt,
    namedBy: owner,
    deleted: deletedAt !== null,
  };
}

@Injectable()
export class LabelRemoteService {
  public constructor(
    private readonly edits: LabelEditService,
    private readonly renames: LabelRenameService,
  ) {}

  public async receive({
    orgId,
    tasks,
    names,
    resending,
  }: ReceivedLabelRows): Promise<void> {
    await this.edits.receive({
      orgId,
      tasks: tasks.flatMap((row) => labelledTaskIn(row) ?? []),
      resending,
    });
    await this.renames.receive(
      orgId,
      names.flatMap((row) => labelNameIn(row) ?? []),
    );
  }
}
