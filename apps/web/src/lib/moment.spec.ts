import { describe, expect, it } from "vitest";

import { momentDay, momentWords } from "~/lib/moment";

const NOW = new Date(2026, 11, 26, 9, 12);

describe("the words of a moment", () => {
  it.each([
    [new Date(2026, 11, 26, 7, 0), "Today 07:00"],
    [new Date(2026, 11, 27, 0, 0), "Tomorrow 00:00"],
    [new Date(2026, 11, 25, 23, 59), "Yesterday 23:59"],
    [new Date(2026, 11, 28, 8, 0), "Mon 28 Dec 08:00"],
    [new Date(2027, 0, 1, 5, 0), "Fri 1 Jan 05:00"],
  ])("%s reads as %s", (at, words) => {
    expect(momentWords(at, NOW)).toBe(words);
  });

  it("gives the year of a day far enough to be confused with another", () => {
    expect(momentWords(new Date(2028, 1, 29, 8, 0), NOW)).toBe(
      "Tue 29 Feb 2028 08:00",
    );
    expect(momentDay(new Date(2025, 11, 24, 8, 0), NOW)).toBe(
      "Wed 24 Dec 2025",
    );
  });
});
