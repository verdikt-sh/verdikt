import type { PublishedRelease } from "@repo/sdk";

type Breaking = PublishedRelease["breaking"];

export function breakingText({ changes, isComplete }: Breaking): string | null {
  const lines = changes.map(({ version, text }) => `  ${version}: ${text}`);
  const unread = isComplete
    ? []
    : ["Not every release in between could be read: read their notes first."];
  if (lines.length === 0) {
    return unread[0] ?? null;
  }
  return ["It breaks:", ...lines, ...unread].join("\n");
}
