export class StorageSeqPulledEvent {
  public constructor(
    public readonly orgId: string,
    public readonly storage: number,
  ) {}
}
