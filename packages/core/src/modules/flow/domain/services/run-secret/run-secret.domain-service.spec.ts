import { RunSecretDomainService } from "@repo/core/modules/flow/domain/services/run-secret/run-secret.domain-service";
import { describe, expect, it } from "vitest";

const SECRET = "lin_typed-at-launch";

function mask(text: string): string {
  return text.replaceAll(SECRET, "••••");
}

describe("RunSecretDomainService", () => {
  const secrets = new RunSecretDomainService();

  it("hides a whole item listed from a secret input", () => {
    expect(secrets.hiddenItem({ repo: "alpha" }, null)).toBe("••••");
  });

  it("masks a secret value wherever it sits inside an item", () => {
    expect(
      secrets.hiddenItem(
        { repo: `alpha ${SECRET}`, tags: [SECRET, "kept"], size: 3 },
        mask,
      ),
    ).toEqual({ repo: "alpha ••••", tags: ["••••", "kept"], size: 3 });
  });

  it("masks a secret value in the outputs of a step", () => {
    expect(
      secrets.maskedOutputs({ summary: `checked ${SECRET}` }, mask),
    ).toEqual({ summary: "checked ••••" });
  });
});
