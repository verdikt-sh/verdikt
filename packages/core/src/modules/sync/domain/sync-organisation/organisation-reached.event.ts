export class OrganisationReachedEvent {
  public constructor(
    public readonly orgId: string,
    public readonly cursor: number,
    public readonly resentAt: Date | null,
  ) {}
}
