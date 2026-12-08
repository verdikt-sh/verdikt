import type {
  CheckedChannel,
  PublishedRelease,
  ReleasePort,
} from "@repo/core/modules/release/adapters/release/release.port";

export class FakeReleaseAdapter implements ReleasePort {
  public published: PublishedRelease | null = null;
  public failure: Error | null = null;
  public asked = 0;
  public askedFor: CheckedChannel[] = [];

  public latest(channel: CheckedChannel): Promise<PublishedRelease | null> {
    this.asked += 1;
    this.askedFor.push(channel);
    if (this.failure !== null) {
      return Promise.reject(this.failure);
    }
    return Promise.resolve(this.published);
  }
}
