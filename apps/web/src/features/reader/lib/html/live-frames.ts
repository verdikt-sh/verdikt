import { documentKindOf } from "~/features/reader/lib/file-path";

const MOST_LIVE = 5;

export function liveFrames(
  recent: readonly string[],
  { tabs, doc }: { tabs: readonly string[]; doc: string | null },
): readonly string[] {
  const front = doc !== null && documentKindOf(doc) === "html" ? [doc] : [];
  const behind = recent.filter((path) => path !== doc && tabs.includes(path));
  return [...front, ...behind].slice(0, MOST_LIVE);
}
