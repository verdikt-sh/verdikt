import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import {
  ArgumentInvalidException,
  VersionedJsonException,
  VersionedJsonFromNewerVersionException,
} from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  AnnotationAggregate,
  type AnnotationKind,
} from "@repo/core/modules/load/domain/annotation/annotation.aggregate";
import { LOAD_MACHINE } from "@repo/core/modules/load/domain/load.catalog";
import type { LoadMachine } from "@repo/core/modules/load/domain/load.types";
import type { LoadAnnotationTable } from "@repo/db/sqlite/tables/load-annotation.table";
import type { Insertable, Selectable } from "kysely";

const MACHINE_KIND = "machine";

const machineJson = versionedJson<LoadMachine>(LOAD_MACHINE);

export type UnreadableMachine = (error: Error, annotationId: string) => void;

function machineOf(
  row: Selectable<LoadAnnotationTable>,
  unreadable: UnreadableMachine,
): LoadMachine | null {
  if (row.kind !== MACHINE_KIND) {
    return null;
  }
  try {
    return machineJson.parse(row.value);
  } catch (error) {
    if (
      error instanceof VersionedJsonException ||
      error instanceof VersionedJsonFromNewerVersionException
    ) {
      unreadable(error, row.id);
      return null;
    }
    throw error;
  }
}

function kindOf(row: Selectable<LoadAnnotationTable>): AnnotationKind {
  if (!AnnotationAggregate.isKind(row.kind)) {
    throw new ArgumentInvalidException(
      `load annotation ${row.id} has an unknown kind`,
    );
  }
  return row.kind;
}

export class AnnotationMapper implements PersistenceMapper<
  AnnotationAggregate,
  LoadAnnotationTable
> {
  public constructor(private readonly unreadable: UnreadableMachine) {}

  public toDomain(row: Selectable<LoadAnnotationTable>): AnnotationAggregate {
    const machine = machineOf(row, this.unreadable);
    return new AnnotationAggregate({
      id: row.id,
      props: {
        at: row.at,
        taskId: row.task_id,
        kind: kindOf(row),
        value: row.kind === MACHINE_KIND ? "" : row.value,
        machine,
      },
      createdAt: row.at,
      updatedAt: row.at,
    });
  }

  public toPersistence(
    annotation: AnnotationAggregate,
  ): Insertable<LoadAnnotationTable> {
    return {
      id: annotation.id,
      at: annotation.at,
      task_id: annotation.taskId,
      kind: annotation.kind,
      value:
        annotation.machine === null
          ? annotation.value
          : machineJson.stringify(annotation.machine),
    };
  }
}
