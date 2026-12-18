import { Injectable } from "@nestjs/common";

export const STEP_OUTPUT_KEY_LONGEST = 64;

export const STEP_OUTPUT_VALUE_BYTES = 16 * 1024;

export const STEP_OUTPUTS_AT_MOST = 100;

export const STEP_OUTPUT_TOO_LARGE = `An output value holds ${String(STEP_OUTPUT_VALUE_BYTES / 1024)} KiB at most.`;

const UTF8 = new TextEncoder();

const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/u;

export interface StepOutput {
  key: string;
  value: string;
}

export interface StepOutputLine {
  text: string;
  keys: ReadonlySet<string>;
}

export type StepOutputRefusalReason = "invalid" | "too-large" | "too-many";

export type StepOutputReading =
  | { output: StepOutput; refusal: null }
  | { output: null; refusal: string; reason: StepOutputRefusalReason };

@Injectable()
export class StepOutputDomainService {
  public read({ text, keys }: StepOutputLine): StepOutputReading {
    const equals = text.indexOf("=");
    const key = equals === -1 ? "" : text.slice(0, equals);
    if (!KEY.test(key) || key.length > STEP_OUTPUT_KEY_LONGEST) {
      return this.refused(
        "invalid",
        `Write an output as key=value, its key made of letters, digits and _, not starting with a digit, ${String(STEP_OUTPUT_KEY_LONGEST)} characters at most.`,
      );
    }
    const value = text.slice(equals + 1);
    if (UTF8.encode(value).length > STEP_OUTPUT_VALUE_BYTES) {
      return this.refused("too-large", STEP_OUTPUT_TOO_LARGE);
    }
    if (!keys.has(key) && keys.size >= STEP_OUTPUTS_AT_MOST) {
      return this.refused(
        "too-many",
        `A step records ${String(STEP_OUTPUTS_AT_MOST)} outputs at most.`,
      );
    }
    return { output: { key, value }, refusal: null };
  }

  private refused(
    reason: StepOutputRefusalReason,
    refusal: string,
  ): StepOutputReading {
    return { output: null, refusal, reason };
  }
}
