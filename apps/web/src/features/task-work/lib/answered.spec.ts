import { expect, it } from "vitest";

import { type Answerer, answeredBy } from "~/features/task-work/lib/answered";

const ANSWER: Answerer = {
  kind: "person",
  by: null,
  via: null,
  script: null,
};

it.each<[Partial<Answerer>, string]>([
  [{}, "by you, in the app"],
  [{ via: "phone/notify" }, "by you through phone/notify"],
  [{ by: "Ada", via: "chat" }, "by Ada through chat"],
  [{ kind: "step" }, "by a judge step"],
  [{ kind: "script", script: "ask.sh" }, "by a notify script through ask.sh"],
])("says who answered %j", (change, words) => {
  expect(answeredBy({ ...ANSWER, ...change })).toBe(words);
});
