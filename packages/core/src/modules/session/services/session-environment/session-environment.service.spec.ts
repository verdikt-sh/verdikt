import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionEnvironmentService } from "@repo/core/modules/session/services/session-environment/session-environment.service";
import type { SessionWorkflowRunService } from "@repo/core/modules/session/services/session-workflow-run/session-workflow-run.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it } from "vitest";

const SHELL: Pick<ShellEnvironmentService, "agentEnvironment"> = {
  agentEnvironment: (extra) => ({ PATH: "/bin", ...extra }),
};

const NO_COPIES: Pick<SessionWorkflowRunService, "scriptClosed"> = {
  scriptClosed: () => Promise.resolve(),
};

describe("SessionEnvironmentService", () => {
  let environments: SessionEnvironmentService;

  beforeEach(() => {
    environments = new SessionEnvironmentService(
      SHELL as ShellEnvironmentService,
      new LoggingService(new FakeLoggerAdapter()),
      NO_COPIES as SessionWorkflowRunService,
    );
  });

  it("tells the names given to a session, after those of the shell", () => {
    const env = { VERDIKT_HOOK_TOKEN: "secret", PATH: "/opt" };

    expect(environments.give("session-1", env)).toBe(env);
    expect(environments.namesOf("session-1")).toEqual([
      "PATH",
      "VERDIKT_HOOK_TOKEN",
    ]);
    expect(environments.namesOf("session-2")).toEqual(["PATH"]);
  });

  it("keeps no value", () => {
    environments.give("session-1", { VERDIKT_HOOK_TOKEN: "s3cr3t" });

    expect(JSON.stringify(Object.values(environments).map(dump))).not.toContain(
      "s3cr3t",
    );
  });

  it("forgets a session once closed", () => {
    environments.give("session-1", { VERDIKT_HOOK_TOKEN: "secret" });

    environments.forget("session-1");

    expect(environments.namesOf("session-1")).toEqual(["PATH"]);
  });
});

function dump(held: unknown): unknown {
  return held instanceof Map ? [...held.entries()] : held;
}
