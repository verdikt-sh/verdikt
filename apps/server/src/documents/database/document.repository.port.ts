export const DOCUMENT_REPOSITORY = Symbol("DOCUMENT_REPOSITORY");

export interface MemberInOrganization {
  organizationId: string;
  memberId: string;
}

export interface VisibleDocument {
  id: string;
  path: string;
  contentHash: string;
  size: number;
  updatedAt: Date;
}

export interface DocumentRepositoryPort {
  ofTask(
    member: MemberInOrganization & { taskId: string },
  ): Promise<VisibleDocument[]>;
  visible(
    member: MemberInOrganization & { id: string },
  ): Promise<VisibleDocument | null>;
}
