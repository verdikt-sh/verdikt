import { Injectable } from "@nestjs/common";

export const FRICTION_SENTENCE_LONGEST = 1000;

export const FRICTIONS_PER_SESSION_HOUR = 20;

const HOUR_MS = 60 * 60 * 1000;

export interface FrictionReport {
  text: string;
  earlier: readonly Date[];
  now: Date;
}

export type FrictionRefusalReason = "invalid" | "too-many";

export type FrictionSentenceReading =
  | { sentence: string; earlier: Date[]; refusal: null }
  | { sentence: null; refusal: string; reason: FrictionRefusalReason };

@Injectable()
export class FrictionSentenceDomainService {
  public read({ text, earlier, now }: FrictionReport): FrictionSentenceReading {
    const sentence = text.trim();
    if (sentence === "") {
      return this.refused("invalid", "Write the friction in one sentence.");
    }
    if (sentence.length > FRICTION_SENTENCE_LONGEST) {
      return this.refused(
        "invalid",
        `A friction is one sentence of at most ${String(FRICTION_SENTENCE_LONGEST)} characters.`,
      );
    }
    const oldest = earlier.at(-FRICTIONS_PER_SESSION_HOUR) ?? null;
    if (
      earlier.length >= FRICTIONS_PER_SESSION_HOUR &&
      oldest !== null &&
      now.getTime() - oldest.getTime() < HOUR_MS
    ) {
      return this.refused(
        "too-many",
        `This session already reported ${String(FRICTIONS_PER_SESSION_HOUR)} frictions in the last hour: report this one later.`,
      );
    }
    return {
      sentence,
      earlier: [...earlier, now].slice(-FRICTIONS_PER_SESSION_HOUR),
      refusal: null,
    };
  }

  private refused(
    reason: FrictionRefusalReason,
    refusal: string,
  ): FrictionSentenceReading {
    return { sentence: null, refusal, reason };
  }
}
