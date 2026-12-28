export class OrganisationReachedEvent {
  public constructor(
    public readonly orgId: string,
    public readonly cursor: number,
  ) {}
}
