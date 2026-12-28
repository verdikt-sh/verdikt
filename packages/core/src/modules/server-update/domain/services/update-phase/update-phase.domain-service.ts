import { Injectable } from "@nestjs/common";
import { ReleaseVersionVO } from "@repo/core/libs/value-objects/release-version.vo";
import type { ServerUpdateProgress } from "@repo/core/modules/server-update/domain/server-update/server-update.types";
import type { ServerUpdateStatus } from "@repo/core/modules/server/domain/server/server-update.types";

const LATE_AFTER_MS = 15 * 60_000;

export interface ObservedUpdate {
  from: string;
  to: string;
  elapsedMs: number;
  version: string | null;
  status: ServerUpdateStatus | null;
  isIncompatible: boolean;
}

@Injectable()
export class UpdatePhaseDomainService {
  public of({
    from,
    to,
    elapsedMs,
    version,
    status,
    isIncompatible,
  }: ObservedUpdate): ServerUpdateProgress {
    const progress = { from, to, failure: null };
    const isInstalled = version !== null && !this.isAbove(to, version);
    if (isInstalled && (status !== null || isIncompatible)) {
      return { ...progress, phase: "done" };
    }
    const run = status?.run ?? null;
    if (
      run?.state === "failed" &&
      (run.version === to || run.failure === "interrupted")
    ) {
      return { ...progress, phase: "failed", failure: run.failure };
    }
    if (elapsedMs > LATE_AFTER_MS) {
      return { ...progress, phase: "late" };
    }
    return { ...progress, phase: isInstalled ? "migrating" : "updating" };
  }

  private isAbove(one: string, other: string): boolean {
    const left = ReleaseVersionVO.parse(one);
    const right = ReleaseVersionVO.parse(other);
    return left === null || right === null || left.isAbove(right);
  }
}
