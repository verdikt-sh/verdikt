export class ServerStateChangedEvent {
  public constructor(
    public readonly orgId: string,
    public readonly connected: boolean,
  ) {}
}
