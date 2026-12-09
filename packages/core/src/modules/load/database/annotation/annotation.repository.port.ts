import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { AnnotationAggregate } from "@repo/core/modules/load/domain/annotation/annotation.aggregate";

export const ANNOTATION_REPOSITORY = Symbol("ANNOTATION_REPOSITORY");

export interface AnnotationRepositoryPort extends RepositoryPort<AnnotationAggregate> {
  findInEffect(start: Date, end: Date): Promise<AnnotationAggregate[]>;
  deleteBefore(before: Date): Promise<void>;
}
