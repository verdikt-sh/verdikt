import type { ReleaseChannel } from "@repo/core/modules/config/config.config";

export const RELEASE_PORT = Symbol("RELEASE_PORT");

export const CHECKED_CHANNELS = [
  "stable",
  "beta",
] as const satisfies readonly ReleaseChannel[];

export type CheckedChannel = (typeof CHECKED_CHANNELS)[number];

export interface PublishedRelease {
  version: string;
  url: string;
}

export interface ReleasePort {
  latest(channel: CheckedChannel): Promise<PublishedRelease | null>;
}
