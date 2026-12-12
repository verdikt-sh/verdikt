import { Injectable } from "@nestjs/common";
import type {
  LogEntry,
  RecentAction,
} from "@repo/core/modules/problem-report/domain/diagnostics/diagnostics.types";
import {
  actionOf,
  detailsOf,
  errorCodeOf,
  errorTypeOf,
  levelOf,
  messageOf,
  momentOf,
  procedureOf,
  requestIdOf,
  serviceOf,
} from "@repo/core/modules/problem-report/mappers/diagnostic-names.mapper";
import { z } from "zod";

const ACTIVITY_MESSAGE = "activity";
const PROBLEM_LEVELS: ReadonlySet<string> = new Set(["warn", "error", "fatal"]);
const MAX_ACTIONS = 30;
const MAX_REQUEST_LINES = 20;
const MAX_PROBLEMS = 60;
const MAX_OTHERS = 40;

const lineSchema = z.looseObject({
  time: z.string(),
  level: z.string(),
  service: z.string(),
  msg: z.string().catch(""),
  kind: z.string().nullable().catch(null),
  name: z.string().nullable().catch(null),
  procedure: z.string().nullable().catch(null),
  requestId: z.string().nullable().catch(null),
  err: z
    .object({
      type: z.string().nullable().catch(null),
      code: z.string().nullable().catch(null),
    })
    .nullable()
    .catch(null),
  exit: z.looseObject({}).nullable().catch(null),
});

type LogLine = z.output<typeof lineSchema>;

export interface LogDigestInput {
  lines: readonly string[];
  requestId: string | null;
}

export interface LogDigest {
  actions: readonly RecentAction[];
  entries: readonly LogEntry[];
}

@Injectable()
export class LogDigestService {
  public digest({ lines, requestId }: LogDigestInput): LogDigest {
    const newestFirst = lines
      .flatMap(parsed)
      .toSorted((one, other) => other.time.localeCompare(one.time));
    const kept = newestFirst.filter((line) => !isActivity(line));
    const ofRequest = kept.filter((line) => isOfRequest(line, requestId));
    const ofOthers = kept.filter((line) => !isOfRequest(line, requestId));
    return {
      actions: newestFirst.flatMap(actionsOf).slice(0, MAX_ACTIONS),
      entries: [
        ...ofRequest.slice(0, MAX_REQUEST_LINES),
        ...ofOthers.filter(isProblem).slice(0, MAX_PROBLEMS),
        ...ofOthers.filter((line) => !isProblem(line)).slice(0, MAX_OTHERS),
      ].map(entryOf),
    };
  }
}

function parsed(line: string): LogLine[] {
  try {
    const json: unknown = JSON.parse(line);
    const { success, data } = lineSchema.safeParse(json);
    return success ? [data] : [];
  } catch {
    return [];
  }
}

function isActivity({ msg }: LogLine): boolean {
  return msg === ACTIVITY_MESSAGE;
}

function isOfRequest(line: LogLine, requestId: string | null): boolean {
  return requestId !== null && line.requestId === requestId;
}

function isProblem({ level }: LogLine): boolean {
  return PROBLEM_LEVELS.has(level);
}

function actionsOf(line: LogLine): RecentAction[] {
  return isActivity(line) && line.kind !== null && line.name !== null
    ? [actionOf({ at: line.time, kind: line.kind, name: line.name })]
    : [];
}

function entryOf(line: LogLine): LogEntry {
  const { time, level, service, msg, err, procedure, requestId, exit } = line;
  return {
    at: momentOf(time),
    level: levelOf(level),
    service: serviceOf(service),
    message: messageOf(msg),
    procedure: procedureOf(procedure),
    requestId: requestIdOf(requestId),
    errorType: errorTypeOf(err?.type ?? null),
    errorCode: errorCodeOf(err?.code ?? null),
    details: detailsOf({ ...exit, ...line }),
  };
}
