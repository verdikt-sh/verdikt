export class MemberRenamedEvent {
  public constructor(
    public readonly organizationId: string,
    public readonly memberId: string,
  ) {}
}
