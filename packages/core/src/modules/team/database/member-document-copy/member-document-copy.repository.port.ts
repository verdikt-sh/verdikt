import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";

export const MEMBER_DOCUMENT_COPY_REPOSITORY = Symbol(
  "MEMBER_DOCUMENT_COPY_REPOSITORY",
);

export interface MemberDocumentCopyOpening {
  taskId: string;
  path: string;
  at: Date;
}

export interface MemberDocumentCopyRelease {
  copy: MemberDocumentCopyAggregate;
  documentId: string;
  at: Date;
}

export interface MemberDocumentCopyRepositoryPort extends RepositoryPort<MemberDocumentCopyAggregate> {
  findByTask(taskId: string): Promise<MemberDocumentCopyAggregate[]>;
  findStale(): Promise<MemberDocumentCopyAggregate[]>;
  findDropped(): Promise<MemberDocumentCopyAggregate[]>;
  open(opening: MemberDocumentCopyOpening): Promise<void>;
  release(release: MemberDocumentCopyRelease): Promise<void>;
  removeByTask(taskId: string): Promise<void>;
  removeByOrganisation(orgId: string): Promise<void>;
}
