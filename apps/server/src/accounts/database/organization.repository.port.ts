export const ORGANIZATION_REPOSITORY = Symbol("ORGANIZATION_REPOSITORY");

export interface OrganizationRepositoryPort {
  findId(): Promise<string | null>;
  ensureId(candidate: { value: string; at: Date }): Promise<string>;
}
