import {
  type ObservedUpdate,
  UpdatePhaseDomainService,
} from "@repo/core/modules/server-update/domain/services/update-phase/update-phase.domain-service";
import type { ServerUpdateRun } from "@repo/core/modules/server/domain/server/server-update.types";
import { describe, expect, it } from "vitest";

const phases = new UpdatePhaseDomainService();

function phaseOf(seen: Partial<ObservedUpdate>) {
  const { phase, failure } = phases.of({
    from: "0.8.0",
    to: "0.9.0",
    elapsedMs: 1_000,
    version: "0.8.0",
    status: null,
    isIncompatible: false,
    ...seen,
  });
  return failure === null ? phase : `${phase}: ${failure}`;
}

function status(version: string, run: Partial<ServerUpdateRun> | null = null) {
  return {
    version,
    way: "compose" as const,
    appVersions: [],
    run:
      run === null
        ? null
        : {
            version: "0.9.0",
            digest: null,
            state: "updating" as const,
            startedAt: null,
            failure: null,
            ...run,
          },
  };
}

function isWatched(minutes: number, version = "0.8.0") {
  return phases.of({
    from: "0.8.0",
    to: "0.9.0",
    elapsedMs: minutes * 60_000,
    version,
    status: version === "0.9.0" ? status(version) : null,
    isIncompatible: false,
  }).isWatched;
}

describe("UpdatePhaseDomainService", () => {
  it("updates while the old server answers, or no server does", () => {
    expect(phaseOf({ status: status("0.8.0", {}) })).toBe("updating");
    expect(phaseOf({ status: null })).toBe("updating");
  });

  it("migrates once the new version answers but takes no call yet, then is done", () => {
    expect(phaseOf({ version: "0.9.0" })).toBe("migrating");
    expect(phaseOf({ version: "0.9.0", status: status("0.9.0") })).toBe("done");
  });

  it("is done when the new version refuses this app, which the banner tells", () => {
    expect(phaseOf({ version: "0.9.0", isIncompatible: true })).toBe("done");
  });

  it("is done when someone installed a later version meanwhile", () => {
    expect(phaseOf({ version: "0.10.0", status: status("0.10.0") })).toBe(
      "done",
    );
  });

  it("fails with the reason of the host, not on the failure of another update", () => {
    const failed = { state: "failed", failure: "not-ready" } as const;

    expect(phaseOf({ status: status("0.8.0", failed) })).toBe(
      "failed: not-ready",
    );
    expect(
      phaseOf({ status: status("0.8.0", { ...failed, version: "0.8.5" }) }),
    ).toBe("updating");
  });

  it("is late after a quarter of an hour, and still ends well after that", () => {
    const elapsedMs = 16 * 60_000;

    expect(phaseOf({ elapsedMs })).toBe("late");
    expect(phaseOf({ elapsedMs, version: "0.9.0" })).toBe("late");
    expect(
      phaseOf({ elapsedMs, version: "0.9.0", status: status("0.9.0") }),
    ).toBe("done");
  });

  it("is watched while it goes on and for an hour, then no longer", () => {
    expect(isWatched(1)).toBe(true);
    expect(isWatched(59)).toBe(true);
    expect(isWatched(61)).toBe(false);
    expect(isWatched(1, "0.9.0")).toBe(false);
  });
});
