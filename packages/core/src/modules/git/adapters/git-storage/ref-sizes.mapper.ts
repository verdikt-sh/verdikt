import { EventLoopPace } from "@repo/core/libs/async/event-loop-pace";
import type { GitRefSize } from "@repo/core/modules/git/adapters/git-storage/git-storage.port";

const LONGEST_TURN_MS = 8;

export interface RefCommit {
  ref: string;
  commit: string;
  at: number;
}

export interface ReachedObjects {
  walked: readonly string[];
  described: readonly string[];
}

type Counted = Omit<GitRefSize, "ref">;

export async function sizesOfRefs(
  refs: readonly RefCommit[],
  { walked, described }: ReachedObjects,
): Promise<GitRefSize[]> {
  const pace = new EventLoopPace(LONGEST_TURN_MS);
  const counted = new Map<string, Counted>();
  const refOfCommit = new Map<string, string>();
  for (const { ref, commit, at } of refs) {
    counted.set(ref, { bytes: 0, files: 0, at });
    if (!refOfCommit.has(commit)) {
      refOfCommit.set(commit, ref);
    }
  }
  let current: string | null = null;
  for (const [index, line] of described.entries()) {
    await pace.breathe();
    const [, type, size = "0"] = line.split(" ");
    if (type === "commit") {
      const [commit = "", ...parents] = (walked[index] ?? "").split(" ");
      current = refOfCommit.get(commit) ?? null;
      for (const parent of parents) {
        if (current !== null && !refOfCommit.has(parent)) {
          refOfCommit.set(parent, current);
        }
      }
    }
    const count = current === null ? undefined : counted.get(current);
    if (count !== undefined && type !== "missing") {
      count.bytes += Number(size);
      count.files += type === "blob" ? 1 : 0;
    }
  }
  return [...counted].map(([ref, count]) => ({ ref, ...count }));
}
