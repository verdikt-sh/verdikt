import { StepInputDomainService } from "@repo/core/modules/script/domain/services/step-input/step-input.domain-service";
import { describe, expect, it } from "vitest";

describe("StepInputDomainService", () => {
  const stepInputs = new StepInputDomainService();

  it("gives a script step the text its flow was launched with, then each flow input with its type", () => {
    expect(
      stepInputs.inputsOf({
        argument: "fix the login",
        inputs: [{ name: "channel", value: "#eng", type: "text" }],
      }),
    ).toEqual({
      arguments: "fix the login",
      channel: { value: "#eng", type: "text" },
    });
  });

  it("names the missing secrets and what to run again once they are added", () => {
    expect(
      stepInputs.secretsLine(
        { missing: ["SLACK_TOKEN"], unreadable: false },
        "test",
      ),
    ).toBe(
      "Verdikt could not find the secret SLACK_TOKEN: add it in Settings › Secrets, then run the test again.\n",
    );
    expect(
      stepInputs.secretsLine(
        { missing: ["A", "B"], unreadable: false },
        "step",
      ),
    ).toBe(
      "Verdikt could not find the secrets A, B: add them in Settings › Secrets, then run the step again.\n",
    );
  });

  it("tells the keychain could not be read before any missing secret", () => {
    expect(
      stepInputs.secretsLine({ missing: ["A"], unreadable: true }, "step"),
    ).toBe(
      "Verdikt could not read the secrets kept on this device: unlock the keychain, or enter them again in Settings › Secrets, then run the step again.\n",
    );
  });
});
