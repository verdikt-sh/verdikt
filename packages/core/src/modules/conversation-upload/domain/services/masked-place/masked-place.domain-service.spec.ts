import { MaskedPlaceDomainService } from "@repo/core/modules/conversation-upload/domain/services/masked-place/masked-place.domain-service";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

const FIRST = "first-secret-0123";
const SECOND = "second-secret-4567";

const service = new MaskedPlaceDomainService();

function spansOf(secret: string, text: string) {
  return [...text.matchAll(new RegExp(secret, "gu"))].map(({ index }) => ({
    start: index,
    end: index + secret.length,
  }));
}

function placesIn(text: string, sizes: readonly number[] = []) {
  const search = service.search({
    longestForm: SECOND.length,
    bytes: (bytes) => bytes,
    spans: (bytes) =>
      [FIRST, SECOND].flatMap((secret) =>
        spansOf(secret, Buffer.from(bytes).toString()),
      ),
  });
  const bytes = Buffer.from(text);
  let at = 0;
  for (const size of [...sizes, bytes.length]) {
    search.add(bytes.subarray(at, at + size));
    at = Math.min(bytes.length, at + size);
  }
  return search.places((secret) => secret.length);
}

function secretsAt(text: string, places: ReturnType<typeof placesIn>) {
  const bytes = Buffer.from(text);
  return places.flatMap((place) => {
    const secret = service.secretAt(place, {
      bytes: bytes.subarray(place.before.start, place.end),
      size: bytes.length,
    });
    return secret === null ? [] : [Buffer.from(secret).toString()];
  });
}

describe("MaskedPlaceDomainService", () => {
  it("finds each secret again in the same content, grown at its end", () => {
    const text = `a long beginning ${FIRST},${SECOND} and ${FIRST}`;

    expect(secretsAt(`${text} and more`, placesIn(text))).toEqual([
      FIRST,
      SECOND,
    ]);
  });

  it("finds nothing in a content that was shifted", () => {
    const text = `a long beginning ${FIRST}`;

    expect(secretsAt(`x${text}`, placesIn(text))).toEqual([]);
  });

  it("trusts a secret with nothing before it only while the size is the same", () => {
    const places = placesIn(FIRST);

    expect(secretsAt(FIRST, places)).toEqual([FIRST]);
    expect(secretsAt(`${FIRST} and more`, places)).toEqual([]);
  });

  it("finds the same secrets however the content is cut", () => {
    void fc.assert(
      fc.property(
        fc.array(fc.constantFrom(FIRST, SECOND, "words, ", "x"), {
          maxLength: 30,
        }),
        fc.array(fc.integer({ min: 1, max: 60 }), { maxLength: 20 }),
        (parts, sizes) => {
          const text = parts.join("");
          const expected = [FIRST, SECOND].filter((secret) =>
            text.includes(secret),
          );

          expect(secretsAt(text, placesIn(text, sizes)).toSorted()).toEqual(
            expected,
          );
        },
      ),
    );
  });
});
