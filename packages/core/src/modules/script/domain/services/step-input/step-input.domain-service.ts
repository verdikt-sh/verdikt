import { Injectable } from "@nestjs/common";

export interface StepInputValue {
  name: string;
  value: string;
  type: string;
}

export interface StepInputSource {
  argument: string;
  inputs: readonly StepInputValue[];
}

export type StepInputs = Record<
  string,
  string | { value: string; type: string }
>;

export type SecretsLineFor = "step" | "test";

export interface SecretsShortfall {
  missing: readonly string[];
  unreadable: boolean;
}

@Injectable()
export class StepInputDomainService {
  public inputsOf({ argument, inputs }: StepInputSource): StepInputs {
    return {
      arguments: argument,
      ...Object.fromEntries(
        inputs.map(({ name, value, type }) => [name, { value, type }]),
      ),
    };
  }

  public secretsLine(
    { missing, unreadable }: SecretsShortfall,
    runAgain: SecretsLineFor,
  ): string {
    if (unreadable) {
      return `Verdikt could not read the secrets kept on this device: unlock the keychain, or enter them again in Settings › Secrets, then run the ${runAgain} again.\n`;
    }
    const listed = missing.join(", ");
    const noun = missing.length === 1 ? "the secret" : "the secrets";
    return `Verdikt could not find ${noun} ${listed}: add ${missing.length === 1 ? "it" : "them"} in Settings › Secrets, then run the ${runAgain} again.\n`;
  }
}
