import type { PublishedReleasePort } from "./published-release.port";

export class InMemoryPublishedReleaseAdapter implements PublishedReleasePort {
  public isPublishedAnswer: boolean | null = true;

  public isPublished(): Promise<boolean> {
    return this.isPublishedAnswer === null
      ? Promise.reject(new Error("GitHub does not answer"))
      : Promise.resolve(this.isPublishedAnswer);
  }
}
