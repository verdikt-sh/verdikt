import { expect, it } from "vitest";

import { rhythmWords } from "~/features/automations/lib/trigger-rhythm";

it.each([
  [1, "every minute"],
  [7, "every 7 minutes"],
  [60, "every hour"],
  [90, "every 90 minutes"],
])("says how often %d minutes is", (minutes, words) => {
  expect(rhythmWords(minutes)).toBe(words);
});
