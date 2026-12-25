import {
  actionOf,
  detailsOf,
  errorCodeOf,
  errorTypeOf,
  isVariable,
  levelOf,
  momentOf,
  procedureOf,
  requestIdOf,
  serviceOf,
  sessionEventOf,
  versionOf,
} from "@repo/core/modules/problem-report/mappers/diagnostic-names.mapper";
import { describe, expect, it } from "vitest";

const AT = "2026-08-01T10:00:00Z";

function named(kind: string) {
  return (name: string) => actionOf({ at: AT, kind, name }).name;
}

describe("the names the Diagnostics may show (ADR-0197)", () => {
  it.each<[string, (text: string) => string | null, string]>([
    ["moment", momentOf, AT],
    ["moment with fractions", momentOf, "2026-08-01T10:00:00.123Z"],
    ["request", requestIdOf, "0190a3c2-7b1e-7c00-8000-000000000001"],
    ["procedure", procedureOf, "task.list"],
    ["error code", errorCodeOf, "TASK.NOT_FOUND"],
    ["error type", errorTypeOf, "TypeError"],
    ["level", levelOf, "error"],
    ["service", serviceOf, "host"],
    ["session event", sessionEventOf, "PreToolUse"],
    ["version", versionOf, "0.3.0-beta.1"],
    ["action", named("action"), "task.create"],
    ["shortcut", named("shortcut"), "open-tab-2"],
    ["command", named("command"), "page:settings/about"],
    ["link command", named("command"), "link"],
  ])("shows a %s only when nothing stands around it", (...[, of, text]) => {
    expect(of(text)).toBe(text);
    for (const more of [`/srv/Zoe ${text}`, `${text} /srv/Zoe`]) {
      expect(of(more)).toBe("unknown");
    }
  });

  it("shows a detail only as a number or the bare name of a signal", () => {
    expect(
      detailsOf({ code: 1, signal: "SIGKILL", status: "/srv/Zoe SIGKILL" }),
    ).toEqual({ code: "1", signal: "SIGKILL" });
    expect(detailsOf({ signal: "SIGKILL /srv/Zoe", prompt: 3 })).toEqual({});
  });

  it("takes a variable's name, never its value", () => {
    expect(isVariable("CLAUDE_CONFIG_DIR")).toBe(true);
    expect(isVariable("CLAUDE_CONFIG_DIR=/srv/Zoe")).toBe(false);
    expect(isVariable("/srv/Zoe CLAUDE_CONFIG_DIR")).toBe(false);
  });
});
