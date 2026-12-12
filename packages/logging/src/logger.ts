import { redactFields, redactText } from "@repo/logging/redact";
import { pino } from "pino";

export type LogLevel = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

export type LogFields = Readonly<Record<string, unknown>>;

const CLOUD_LOGGING_SEVERITY: Readonly<Record<string, string>> = {
  trace: "DEBUG",
  debug: "DEBUG",
  info: "INFO",
  warn: "WARNING",
  error: "ERROR",
  fatal: "CRITICAL",
};

export interface Logger {
  trace(message: string, fields?: LogFields): void;
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  fatal(message: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

export interface LogSink {
  write(line: string): void;
}

export type LogDestination = LogSink | number | string;

export interface PinoLoggerOptions {
  level: LogLevel;
  bindings: LogFields;
  destination: LogDestination;
}

export function createPinoLogger(options: PinoLoggerOptions): Logger {
  return new PinoLogger(
    pino(
      {
        level: options.level,
        base: { ...options.bindings },
        timestamp: pino.stdTimeFunctions.isoTime,
        formatters: {
          level: (label) => ({
            level: label,
            severity: CLOUD_LOGGING_SEVERITY[label] ?? "DEFAULT",
          }),
          bindings: redactFields,
          log: redactFields,
        },
      },
      typeof options.destination === "object"
        ? options.destination
        : pino.destination({
            dest: options.destination,
            sync: true,
            mkdir: true,
          }),
    ),
  );
}

class PinoLogger implements Logger {
  public constructor(private readonly logger: pino.Logger) {}

  public trace(message: string, fields?: LogFields): void {
    this.logger.trace(fields ?? {}, redactText(message));
  }

  public debug(message: string, fields?: LogFields): void {
    this.logger.debug(fields ?? {}, redactText(message));
  }

  public info(message: string, fields?: LogFields): void {
    this.logger.info(fields ?? {}, redactText(message));
  }

  public warn(message: string, fields?: LogFields): void {
    this.logger.warn(fields ?? {}, redactText(message));
  }

  public error(message: string, fields?: LogFields): void {
    this.logger.error(fields ?? {}, redactText(message));
  }

  public fatal(message: string, fields?: LogFields): void {
    this.logger.fatal(fields ?? {}, redactText(message));
  }

  public child(bindings: LogFields): Logger {
    return new PinoLogger(this.logger.child(redactFields(bindings)));
  }
}
