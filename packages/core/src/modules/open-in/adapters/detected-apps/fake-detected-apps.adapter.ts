import type { DetectedAppsPort } from "@repo/core/modules/open-in/adapters/detected-apps/detected-apps.port";
import type { OpenInApp } from "@repo/core/modules/open-in/domain/open-in/open-in.types";

export const FAKE_DETECTED_APPS: readonly string[] = ["finder", "terminal"];

export class FakeDetectedAppsAdapter implements DetectedAppsPort {
  public constructor(
    private readonly present: readonly string[] | null = FAKE_DETECTED_APPS,
  ) {}

  public detect(apps: readonly OpenInApp[]): Promise<readonly string[] | null> {
    const { present } = this;
    return Promise.resolve(
      present === null
        ? null
        : apps.filter((app) => present.includes(app.id)).map((app) => app.id),
    );
  }
}
