import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  DiagnosticsFields,
  DiagnosticsVersions,
  LogEntry,
  ReportedFailure,
} from "@repo/core/modules/problem-report/domain/diagnostics/diagnostics.types";

const MAX_LENGTH = 40_000;
const SHORTEST_FENCE = 3;

interface Section {
  title: string;
  lines: readonly string[] | string | null;
}

export class DiagnosticsVO extends ValueObject<DiagnosticsFields> {
  public get text(): string {
    const before = this.sections.map(textOf).join("\n\n");
    const logs = this.logLines(MAX_LENGTH - before.length);
    return fenced(`${before}\n\n${textOf({ title: "Logs", lines: logs })}`);
  }

  protected validate(_props: DiagnosticsFields): void {}

  private get sections(): Section[] {
    const { versions, screen, failure, session, environment, actions } =
      this.props;
    return [
      {
        title: "Versions",
        lines: versions === null ? null : linesOf(versions),
      },
      {
        title: "Screen",
        lines: [screen, ...(failure === null ? [] : [failureLine(failure)])],
      },
      sessionSection(session),
      { title: "Environment", lines: environment },
      ...(actions === "left-out"
        ? []
        : [
            {
              title: "Recent actions",
              lines:
                actions?.map(({ at, kind, name }) => `${at} ${kind} ${name}`) ??
                null,
            },
          ]),
    ];
  }

  private logLines(room: number): readonly string[] | null {
    if (this.props.logs === null) {
      return null;
    }
    const kept: string[] = [];
    let left = room;
    for (const entry of this.props.logs) {
      const line = logLine(entry);
      left -= line.length + 1;
      if (left < 0) {
        break;
      }
      kept.push(line);
    }
    return kept;
  }
}

function sessionSection(session: DiagnosticsFields["session"]): Section {
  const title = "Session";
  if (session === "not-on-screen") {
    return { title, lines: "none on screen" };
  }
  return session?.length === 0
    ? { title, lines: "no event received yet" }
    : {
        title,
        lines:
          session?.map(({ at, event, status }) => `${at} ${event} ${status}`) ??
          null,
      };
}

function textOf({ title, lines }: Section): string {
  if (lines === null) {
    return `${title}: not available`;
  }
  if (typeof lines === "string") {
    return `${title}: ${lines}`;
  }
  return lines.length === 0
    ? `${title}: none`
    : [`${title}:`, ...lines.map((line) => `  ${line}`)].join("\n");
}

function linesOf(versions: DiagnosticsVersions): string[] {
  return [
    `Verdikt: ${versions.app} (${versions.channel})`,
    `Operating system: ${versions.os}`,
    `Machine: ${versions.machine}`,
    ...versions.agents.map(({ label, version }) => `${label}: ${version}`),
    `Server: ${versions.server}`,
  ];
}

function failureLine({ at, code, procedure, requestId }: ReportedFailure) {
  return [
    `Failed: ${code}`,
    `at=${at}`,
    ...labelled({ procedure, request: requestId }),
  ].join(" ");
}

function logLine(entry: LogEntry): string {
  const error = [entry.errorType, entry.errorCode].filter(
    (part) => part !== null,
  );
  return [
    entry.at,
    entry.level,
    entry.service,
    entry.message,
    ...labelled({
      procedure: entry.procedure,
      request: entry.requestId,
      ...entry.details,
    }),
    ...(error.length === 0 ? [] : [`| ${error.join(" ")}`]),
  ].join(" ");
}

function labelled(values: Record<string, string | null>): string[] {
  return Object.entries(values).flatMap(([label, value]) =>
    value === null ? [] : [`${label}=${value}`],
  );
}

function fenced(text: string): string {
  const longest = Math.max(
    SHORTEST_FENCE - 1,
    ...[...text.matchAll(/`+/gu)].map(([run]) => run.length),
  );
  const fence = "`".repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}\n`;
}
