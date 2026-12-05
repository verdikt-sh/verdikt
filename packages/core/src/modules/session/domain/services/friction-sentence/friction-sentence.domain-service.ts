import { Injectable } from "@nestjs/common";
import { FRICTION_SENTENCE_LONGEST } from "@repo/server-contract/frictions.contract";

export type FrictionSentenceReading =
  | { sentence: string; refusal: null }
  | { sentence: null; refusal: string };

@Injectable()
export class FrictionSentenceDomainService {
  public read(text: string): FrictionSentenceReading {
    const sentence = text.trim();
    if (sentence === "") {
      return {
        sentence: null,
        refusal: "Write the friction in one sentence.",
      };
    }
    if (sentence.length > FRICTION_SENTENCE_LONGEST) {
      return {
        sentence: null,
        refusal: `A friction is one sentence of at most ${String(FRICTION_SENTENCE_LONGEST)} characters.`,
      };
    }
    return { sentence, refusal: null };
  }
}
