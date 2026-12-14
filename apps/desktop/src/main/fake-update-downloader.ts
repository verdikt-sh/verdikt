import type { UpdateDownloader } from "./update-broker.js";

export class FakeUpdateDownloader implements UpdateDownloader {
  public installed: string | null = null;
  private downloaded: string | null = null;

  public constructor(private readonly offers = true) {}

  public download(version: string): Promise<string | null> {
    if (!this.offers) {
      return Promise.resolve(null);
    }
    this.downloaded = version;
    return Promise.resolve(version);
  }

  public install(): void {
    this.installed = this.downloaded;
  }
}
