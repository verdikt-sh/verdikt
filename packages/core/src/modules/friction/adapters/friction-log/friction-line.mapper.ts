import {
  FRICTION_LINE_VERSION,
  type FrictionLine,
  frictionLineSchema,
} from "@repo/core/modules/friction/adapters/friction-log/friction-line.schema";
import type {
  FrictionLogEntry,
  FrictionLogPage,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";

export const FRICTION_LINE_MAX_BYTES = 16 * 1024;

const READ_MAX_BYTES = 1024 * 1024;

export function readSizeOf(limit: number): number {
  return Math.min(Math.max(limit, 1) * FRICTION_LINE_MAX_BYTES, READ_MAX_BYTES);
}

const NEWLINE = 0x0a;

export function lineOf(friction: Friction): string {
  const line: FrictionLine = {
    v: FRICTION_LINE_VERSION,
    id: friction.id,
    reportedAt: friction.reportedAt.toISOString(),
    sentence: friction.sentence,
    taskId: friction.taskId,
    sessionId: friction.sessionId,
    orgId: friction.orgId,
    owner: friction.owner,
    repo: { name: friction.repo.name, remote: friction.repo.remote },
    model: friction.model,
    claudeCodeVersion: friction.claudeCodeVersion,
  };
  return `${JSON.stringify(line)}\n`;
}

function frictionOf(text: string): Friction | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const read = frictionLineSchema.safeParse(raw);
  if (!read.success) {
    return null;
  }
  const { v: _version, reportedAt, ...friction } = read.data;
  return { ...friction, reportedAt: new Date(reportedAt) };
}

export interface ReadBytes {
  bytes: Buffer;
  offset: number;
  limit: number;
}

export function pageOf({ bytes, offset, limit }: ReadBytes): FrictionLogPage {
  const entries: FrictionLogEntry[] = [];
  let start = 0;
  while (entries.length < limit) {
    const newline = bytes.indexOf(NEWLINE, start);
    if (newline === -1) {
      break;
    }
    entries.push({
      friction: frictionOf(bytes.subarray(start, newline).toString("utf8")),
      end: offset + newline + 1,
    });
    start = newline + 1;
  }
  if (entries.length === 0 && bytes.length >= FRICTION_LINE_MAX_BYTES) {
    entries.push({ friction: null, end: offset + bytes.length });
    start = bytes.length;
  }
  return { entries, end: offset + start };
}
