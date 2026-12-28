import type { UpdateVersionVO } from "~/server-update/domain/update-version.vo";

export const PUBLISHED_RELEASE_PORT = Symbol("PUBLISHED_RELEASE_PORT");

export interface PublishedReleasePort {
  isPublished(version: UpdateVersionVO): Promise<boolean>;
}
