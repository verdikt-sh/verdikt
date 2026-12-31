import { Injectable } from "@nestjs/common";

import type { StoredShare, StoredSize } from "~/storage/domain/stored-kind";
import type { StoredTask } from "~/storage/domain/stored-task";

const RECENT_MS = 90 * 86_400_000;

type StoredTaskState =
  | "open"
  | "archived-under-90-days"
  | "archived-over-90-days"
  | "unknown";

export interface SharesToSort {
  shares: readonly StoredShare[];
  tasks: readonly StoredTask[];
  names: ReadonlyMap<string, string>;
  now: Date;
}

interface MemberShare extends StoredSize {
  memberId: string | null;
  name: string | null;
}

interface RepoShare extends StoredSize {
  repo: string | null;
}

interface TaskStateShare extends StoredSize {
  state: StoredTaskState;
}

export interface StorageBreakdown {
  byMember: MemberShare[];
  byRepo: RepoShare[];
  byTaskState: TaskStateShare[];
}

interface KeyedSize<Key> extends StoredSize {
  key: Key;
}

function stateOf(task: StoredTask | null, now: Date): StoredTaskState {
  if (task === null) {
    return "unknown";
  }
  if (task.archivedAt === null) {
    return "open";
  }
  return now.getTime() - task.archivedAt.getTime() < RECENT_MS
    ? "archived-under-90-days"
    : "archived-over-90-days";
}

function sumBy<Key>(
  shares: readonly StoredShare[],
  keyOf: (share: StoredShare) => Key,
): KeyedSize<Key>[] {
  const sums = new Map<Key, StoredSize>();
  for (const share of shares) {
    const key = keyOf(share);
    const sum = sums.get(key) ?? { bytes: 0, count: 0 };
    sums.set(key, {
      bytes: sum.bytes + share.bytes,
      count: sum.count + share.count,
    });
  }
  return [...sums]
    .map(([key, size]) => ({ key, ...size }))
    .toSorted((left, right) => right.bytes - left.bytes);
}

@Injectable()
export class StorageBreakdownDomainService {
  public sort({ shares, tasks, names, now }: SharesToSort): StorageBreakdown {
    const known = new Map(tasks.map((task) => [task.id, task]));
    const taskOf = ({ taskId }: StoredShare): StoredTask | null =>
      taskId === null ? null : (known.get(taskId) ?? null);
    return {
      byMember: sumBy(shares, ({ memberId }) =>
        names.has(memberId) ? memberId : null,
      ).map(({ key, ...size }) => ({
        memberId: key,
        name: key === null ? null : (names.get(key) ?? null),
        ...size,
      })),
      byRepo: sumBy(shares, (share) => taskOf(share)?.repoName ?? null).map(
        ({ key, ...size }) => ({ repo: key, ...size }),
      ),
      byTaskState: sumBy(shares, (share) => stateOf(taskOf(share), now)).map(
        ({ key, ...size }) => ({ state: key, ...size }),
      ),
    };
  }
}
