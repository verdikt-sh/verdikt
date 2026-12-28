import { SessionPermissionDomainService } from "@repo/core/modules/session/domain/services/session-permission/session-permission.domain-service";
import { describe, expect, it } from "vitest";

const service = new SessionPermissionDomainService();

describe("SessionPermissionDomainService", () => {
  it.each([
    ["auto", "accept-edits", true],
    ["full-access", "auto", true],
    ["accept-edits", "auto", false],
    ["auto", "auto", false],
    ["own", "ask", true],
    ["accept-edits", "own", true],
    ["own", "own", false],
    ["own", "full-access", false],
    ["ask", "own", false],
  ] as const)("%s next to %s is wider: %s", (...[mode, than, wider]) => {
    expect(service.isWider(mode, than)).toBe(wider);
  });

  it("starts with the narrower of the preference and the parent's mode", () => {
    expect(
      service.startingMode({
        asked: null,
        preferred: "full-access",
        parent: "accept-edits",
      }).mode,
    ).toBe("accept-edits");
    expect(
      service.startingMode({ asked: null, preferred: "ask", parent: "auto" })
        .mode,
    ).toBe("ask");
  });

  it("keeps the preference under a parent with full access", () => {
    expect(
      service.startingMode({
        asked: null,
        preferred: "own",
        parent: "full-access",
      }).mode,
    ).toBe("own");
  });

  it("takes the parent's mode when the two cannot be compared", () => {
    expect(
      service.startingMode({ asked: null, preferred: "own", parent: "auto" })
        .mode,
    ).toBe("auto");
    expect(
      service.startingMode({ asked: null, preferred: "auto", parent: "own" })
        .mode,
    ).toBe("own");
  });

  it("refuses a wider mode asked for, with the modes it allows", () => {
    expect(
      service.startingMode({
        asked: "full-access",
        preferred: "own",
        parent: "accept-edits",
      }),
    ).toEqual({ mode: null, allowed: ["ask", "accept-edits"] });
    expect(
      service.startingMode({
        asked: "accept-edits",
        preferred: "own",
        parent: "auto",
      }),
    ).toEqual({ mode: "accept-edits", allowed: null });
  });
});
