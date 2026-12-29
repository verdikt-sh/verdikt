import { AGENT_LOG_MESSAGES } from "@repo/core/modules/problem-report/domain/diagnostics/agent-log-messages.catalog";
import { COMMAND_LOG_MESSAGES } from "@repo/core/modules/problem-report/domain/diagnostics/command-log-messages.catalog";
import { FLOW_LOG_MESSAGES } from "@repo/core/modules/problem-report/domain/diagnostics/flow-log-messages.catalog";
import { GIT_LOG_MESSAGES } from "@repo/core/modules/problem-report/domain/diagnostics/git-log-messages.catalog";
import { LOG_DETAILS } from "@repo/core/modules/problem-report/domain/diagnostics/log-details.catalog";
import { LOG_MESSAGES } from "@repo/core/modules/problem-report/domain/diagnostics/log-messages.catalog";
import { NOTIFICATION_LOG_MESSAGES } from "@repo/core/modules/problem-report/domain/diagnostics/notification-log-messages.catalog";
import { SCREENS } from "@repo/core/modules/problem-report/domain/diagnostics/screens.catalog";

const UNKNOWN = "unknown";
const OTHER_MESSAGE = "another message";

const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/u;
const REQUEST_ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu;
const PROCEDURE = /^[a-z][A-Za-z]{0,39}(?:\.[a-z][A-Za-z]{0,39}){1,2}$/u;
const CODE = /^(?=.{1,80}$)[A-Z][A-Z0-9_]*(?:\.[A-Z0-9_]+)?$/u;
const ERROR_TYPE = /^(?:[A-Z][A-Za-z]{0,60})?(?:Error|Exception)$/u;
const LEVEL = /^(?:trace|debug|info|warn|error|fatal)$/u;
const SERVICE = /^(?:main|host|renderer|server|pty)$/u;
const SESSION_EVENT = /^[A-Z][A-Za-z]{1,39}$/u;
const VERSION = /^v?\d+(?:\.\d+){1,3}(?:[-+][\w.+-]{1,40})?$/u;
const VARIABLE = /^[A-Za-z_]\w{0,119}$/u;

const SIGNAL = /^SIG[A-Z0-9]{1,10}$/u;

const ACTIONS: ReadonlyMap<string, RegExp> = new Map([
  ["action", PROCEDURE],
  ["shortcut", /^[a-z][a-z\d-]{0,39}$/u],
  [
    "command",
    /^(?:(?:page|create|action|document|report):[a-z/-]{1,60}|link)$/u,
  ],
]);

function only(shape: RegExp, text: string): string {
  return shape.test(text) ? text : UNKNOWN;
}

function onlyIfAny(shape: RegExp, text: string | null): string | null {
  return text === null ? null : only(shape, text);
}

export function momentOf(text: string): string {
  return only(MOMENT, text);
}

export function screenOf(text: string): string {
  return SCREENS.has(text) ? text : UNKNOWN;
}

export function codeOf(text: string): string {
  return only(CODE, text);
}

export function errorCodeOf(text: string | null): string | null {
  return onlyIfAny(CODE, text);
}

export function errorTypeOf(text: string | null): string | null {
  return onlyIfAny(ERROR_TYPE, text);
}

export function procedureOf(text: string | null): string | null {
  return onlyIfAny(PROCEDURE, text);
}

export function requestIdOf(text: string | null): string | null {
  return onlyIfAny(REQUEST_ID, text);
}

export function levelOf(text: string): string {
  return only(LEVEL, text);
}

export function serviceOf(text: string): string {
  return only(SERVICE, text);
}

export function messageOf(text: string): string {
  return LOG_MESSAGES.has(text) ||
    AGENT_LOG_MESSAGES.has(text) ||
    COMMAND_LOG_MESSAGES.has(text) ||
    GIT_LOG_MESSAGES.has(text) ||
    FLOW_LOG_MESSAGES.has(text) ||
    NOTIFICATION_LOG_MESSAGES.has(text)
    ? text
    : OTHER_MESSAGE;
}

export function detailsOf(
  fields: Readonly<Record<string, unknown>>,
): Record<string, string> {
  return Object.fromEntries(
    [...LOG_DETAILS].flatMap((name) => {
      const value = fields[name];
      const isShown =
        typeof value === "number" ||
        (typeof value === "string" && SIGNAL.test(value));
      return isShown ? [[name, String(value)]] : [];
    }),
  );
}

export function sessionEventOf(text: string): string {
  return only(SESSION_EVENT, text);
}

export function versionOf(text: string): string {
  return only(VERSION, text);
}

export function isVariable(text: string): boolean {
  return VARIABLE.test(text);
}

export function actionOf({
  at,
  kind,
  name,
}: {
  at: string;
  kind: string;
  name: string;
}): { at: string; kind: string; name: string } {
  if (kind === "screen") {
    return { at: momentOf(at), kind, name: screenOf(name) };
  }
  const shape = ACTIONS.get(kind);
  return shape === undefined
    ? { at: momentOf(at), kind: UNKNOWN, name: UNKNOWN }
    : { at: momentOf(at), kind, name: only(shape, name) };
}
