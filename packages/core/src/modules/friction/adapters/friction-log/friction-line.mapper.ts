import { VersionedJsonFromNewerVersionException } from "@repo/core/libs/exceptions/exception";
import {
  FRICTION_LINE_JSON,
  type FrictionLine,
} from "@repo/core/modules/friction/adapters/friction-log/friction-line.schema";
import type {
  FrictionLogEntry,
  FrictionLogPage,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import {
  AGENT_BEFORE_NAMES,
  claudeCodeVersionOf,
} from "@repo/core/modules/friction/domain/friction/friction-agent.catalog";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";

export const FRICTION_LINE_MAX_BYTES = 16 * 1024;

export const FRICTION_LOG_MAX_BYTES = 32 * 1024 * 1024;

const READ_MAX_BYTES = 1024 * 1024;

const NEWLINE = 0x0a;

export interface ReadBytes {
  bytes: Buffer;
  offset: number;
  limit: number;
}

type ReadLine = { friction: Friction | null } | "newer";

export class FrictionLineMapper {
  public readSizeOf(limit: number): number {
    return Math.min(
      Math.max(limit, 1) * FRICTION_LINE_MAX_BYTES,
      READ_MAX_BYTES,
    );
  }

  public lineOf(friction: Friction): string {
    const line: FrictionLine = {
      id: friction.id,
      reportedAt: friction.reportedAt.toISOString(),
      sentence: friction.sentence,
      taskId: friction.taskId,
      sessionId: friction.sessionId,
      orgId: friction.orgId,
      owner: friction.owner,
      repo: { name: friction.repo.name, remote: friction.repo.remote },
      model: friction.model,
      claudeCodeVersion: claudeCodeVersionOf(
        friction.agent,
        friction.agentVersion,
      ),
      agent: friction.agent,
      agentVersion: friction.agentVersion,
    };
    return `${FRICTION_LINE_JSON.stringify(line)}\n`;
  }

  public pageOf({ bytes, offset, limit }: ReadBytes): FrictionLogPage {
    const entries: FrictionLogEntry[] = [];
    let start = 0;
    while (entries.length < limit) {
      const newline = bytes.indexOf(NEWLINE, start);
      if (newline === -1) {
        break;
      }
      const read = this.read(bytes.subarray(start, newline).toString("utf8"));
      if (read === "newer") {
        return { entries, end: offset + start, newer: true };
      }
      entries.push({ friction: read.friction, end: offset + newline + 1 });
      start = newline + 1;
    }
    if (entries.length === 0 && bytes.length >= FRICTION_LINE_MAX_BYTES) {
      entries.push({ friction: null, end: offset + bytes.length });
      start = bytes.length;
    }
    return { entries, end: offset + start, newer: false };
  }

  private read(text: string): ReadLine {
    let line: FrictionLine;
    try {
      line = FRICTION_LINE_JSON.parse(text);
    } catch (error) {
      return error instanceof VersionedJsonFromNewerVersionException
        ? "newer"
        : { friction: null };
    }
    const { reportedAt, claudeCodeVersion, ...friction } = line;
    return {
      friction: {
        ...friction,
        reportedAt: new Date(reportedAt),
        agent: friction.agent ?? AGENT_BEFORE_NAMES,
        agentVersion: friction.agentVersion ?? claudeCodeVersion,
      },
    };
  }
}
