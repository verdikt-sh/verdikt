import { Injectable } from "@nestjs/common";

export const STEP_OUTPUT_KEY_LONGEST = 64;

export const STEP_OUTPUT_VALUE_BYTES = 64 * 1024;

export const STEP_OUTPUTS_AT_MOST = 100;

export const STEP_OUTPUT_TOO_LARGE = `An output value holds ${String(STEP_OUTPUT_VALUE_BYTES / 1024)} KiB at most.`;

const UTF8 = new TextEncoder();

const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/u;

const INVALID_KEY = `Write an output as key=value, its key made of letters, digits and _, not starting with a digit, ${String(STEP_OUTPUT_KEY_LONGEST)} characters at most.`;

export interface StepOutput {
  key: string;
  value: string;
}

export interface StepOutputLine {
  text: string;
  keys: ReadonlySet<string>;
  declared: readonly string[] | null;
}

export interface StepOutputCheck {
  output: StepOutput;
  keys: ReadonlySet<string>;
  declared: readonly string[] | null;
}

export type StepOutputRefusalReason =
  | "invalid"
  | "undeclared"
  | "too-large"
  | "too-many";

export type StepOutputReading =
  | { output: StepOutput; refusal: null }
  | { output: null; refusal: string; reason: StepOutputRefusalReason };

@Injectable()
export class StepOutputDomainService {
  public read({ text, keys, declared }: StepOutputLine): StepOutputReading {
    const equals = text.indexOf("=");
    return this.readOutput({
      output: {
        key: equals === -1 ? "" : text.slice(0, equals),
        value: text.slice(equals + 1),
      },
      keys,
      declared,
    });
  }

  public readOutput({
    output,
    keys,
    declared,
  }: StepOutputCheck): StepOutputReading {
    const { key, value } = output;
    if (!this.validKey(key)) {
      return this.refused("invalid", INVALID_KEY);
    }
    if (declared !== null && !declared.includes(key)) {
      return this.refused(
        "undeclared",
        declared.length === 0
          ? `This step declares no output "${key}": it declares none.`
          : `This step declares no output "${key}": it declares ${declared.join(", ")}.`,
      );
    }
    if (!this.fits(value)) {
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

  public refusalOf({ key, value }: StepOutput): string | null {
    if (!this.validKey(key)) {
      return INVALID_KEY;
    }
    return this.fits(value) ? null : STEP_OUTPUT_TOO_LARGE;
  }

  private validKey(key: string): boolean {
    return KEY.test(key) && key.length <= STEP_OUTPUT_KEY_LONGEST;
  }

  private fits(value: string): boolean {
    return UTF8.encode(value).length <= STEP_OUTPUT_VALUE_BYTES;
  }

  private refused(
    reason: StepOutputRefusalReason,
    refusal: string,
  ): StepOutputReading {
    return { output: null, refusal, reason };
  }
}
