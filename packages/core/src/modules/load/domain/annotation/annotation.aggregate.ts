import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { LoadMachine } from "@repo/core/modules/load/domain/load.types";

export const ANNOTATION_KINDS = [
  "version",
  "machine",
  "commit",
  "script",
  "skill",
  "flow",
  "turn",
  "docker",
] as const;

export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

export interface AnnotationProps {
  at: Date;
  taskId: string | null;
  kind: AnnotationKind;
  value: string;
  machine: LoadMachine | null;
}

export interface WriteAnnotationInput {
  id: string;
  at: Date;
  taskId: string | null;
  kind: AnnotationKind;
  value: string;
}

export class AnnotationAggregate extends Entity<AnnotationProps> {
  public static write(input: WriteAnnotationInput): AnnotationAggregate {
    return new AnnotationAggregate({
      id: input.id,
      props: { ...input, machine: null },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public static writeMachine(input: {
    id: string;
    at: Date;
    machine: LoadMachine;
  }): AnnotationAggregate {
    return new AnnotationAggregate({
      id: input.id,
      props: {
        at: input.at,
        taskId: null,
        kind: "machine",
        value: "",
        machine: { ...input.machine },
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get at(): Date {
    return this.props.at;
  }

  public get taskId(): string | null {
    return this.props.taskId;
  }

  public static isKind(kind: string): kind is AnnotationKind {
    return ANNOTATION_KINDS.some((known) => known === kind);
  }

  public get kind(): AnnotationKind {
    return this.props.kind;
  }

  public get value(): string {
    return this.props.value;
  }

  public get machine(): LoadMachine | null {
    return this.props.machine;
  }
}
