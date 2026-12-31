import { Injectable } from "@nestjs/common";
import type { RunStatus } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";

const HOUR_MS = 60 * 60_000;
const MOST_AN_HOUR = 20;

@Injectable()
export class EventQueueDomainService {
  public keepsItsPlace(status: RunStatus): boolean {
    return status === "working";
  }

  public countedSince(at: Date, resumedAt: Date | null): Date {
    const hourAgo = new Date(at.getTime() - HOUR_MS);
    return resumedAt !== null && resumedAt > hourAgo ? resumedAt : hourAgo;
  }

  public isTooMany(started: number): boolean {
    return started >= MOST_AN_HOUR;
  }
}
