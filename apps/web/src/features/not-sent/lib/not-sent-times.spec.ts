import { expect, it } from "vitest";

import {
  nextTryWords,
  sinceWords,
} from "~/features/not-sent/lib/not-sent-times";

const NOW = new Date(2026, 10, 14, 12, 0);

function minutesAhead(minutes: number): string {
  return new Date(NOW.getTime() + minutes * 60_000).toISOString();
}

it.each([
  [new Date(2026, 10, 14, 10, 5), "since today 10:05"],
  [new Date(2026, 10, 13, 9, 0), "since yesterday 09:00"],
  [new Date(2026, 10, 10, 9, 0), "since Tue 10 Nov 09:00"],
])("says since when", (at, words) => {
  expect(sinceWords(at.toISOString(), NOW)).toBe(words);
});

it.each([
  [-1, "Next try soon."],
  [0.5, "Next try in less than a minute."],
  [2.2, "Next try in 3 min."],
])("says when it is tried next, %d minutes ahead", (minutes, words) => {
  expect(nextTryWords(minutesAhead(minutes), NOW)).toBe(words);
});
