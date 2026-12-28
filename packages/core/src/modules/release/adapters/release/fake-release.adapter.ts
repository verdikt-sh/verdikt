import type {
  CheckedChannel,
  PublishedRelease,
  ReleasePort,
} from "@repo/core/modules/release/adapters/release/release.port";
import type { ReleaseHistory } from "@repo/core/modules/release/domain/breaking-changes/breaking-changes.types";

export class FakeReleaseAdapter implements ReleasePort {
  public published: PublishedRelease | null = null;
  public failure: Error | null = null;
  public asked = 0;
  public askedFor: CheckedChannel[] = [];
  public past: ReleaseHistory = { releases: [], isWhole: true };
  public historyAsked = 0;

  public latest(channel: CheckedChannel): Promise<PublishedRelease | null> {
    this.asked += 1;
    this.askedFor.push(channel);
    if (this.failure !== null) {
      return Promise.reject(this.failure);
    }
    return Promise.resolve(this.published);
  }

  public history(): Promise<ReleaseHistory> {
    this.historyAsked += 1;
    return this.failure === null
      ? Promise.resolve(this.past)
      : Promise.reject(this.failure);
  }
}
