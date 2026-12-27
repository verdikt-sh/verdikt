import { describe, expect, it } from "vitest";

import { trustAsk } from "~/__tests__/tools";
import {
  scriptOf,
  whyConfirmAsked,
  whySecretAsked,
  whyTrustAsked,
} from "~/features/tools/lib/tool-question";

const CLAUDE = {
  caller: { kind: "agent", taskId: "one", sessionId: "two", agent: "Claude" },
} as const;

const BEFORE = { secrets: ["VIDEO_API_KEY"], confirm: "always" } as const;

it("names a script from its tools folder, of the repo or of the user", () => {
  expect(scriptOf(".verdikt/tools/videos/captions.py")).toBe(
    "videos/captions.py",
  );
  expect(scriptOf("~/.verdikt/tools/tidy")).toBe("tidy");
});

it("says who wrote a script outside this task, and that the user has not trusted it", () => {
  expect(
    whyTrustAsked(CLAUDE, trustAsk({ changedInTask: false, changedBy: "Sam" })),
  ).toBe("Sam wrote it, and you have not trusted it yet.");
  expect(
    whyTrustAsked(
      CLAUDE,
      trustAsk({ trust: "changed", changedInTask: false, changedBy: null }),
    ),
  ).toBe("Someone changed it, and you have not trusted it yet.");
});

it.each([
  [false, "Claude wrote it in this task, so it was not there at launch."],
  [true, "It was there at launch, and Claude changed it in this task."],
  [null, "Claude wrote it in this task."],
])(
  "says of an untrusted script edited in this task whether it was there at the start: %s",
  (inRepoAtStart, sentence) => {
    expect(whyTrustAsked(CLAUDE, trustAsk({ inRepoAtStart }))).toBe(sentence);
  },
);

it("says that a tool is new in the checkout when the task did not write it", () => {
  const ask = trustAsk({
    changedInTask: false,
    inRepoAtStart: null,
    newInCheckout: true,
  });
  expect(whyTrustAsked(CLAUDE, ask)).toBe(
    "It is new in your checkout, and you have not trusted it yet.",
  );
  expect(whyTrustAsked(CLAUDE, { ...ask, newInCheckout: false })).toBe(
    "You have not trusted it yet.",
  );
  expect(whyTrustAsked(CLAUDE, { ...ask, trust: "changed" })).toBe(
    "It changed since you last trusted it.",
  );
});

it("names nobody for a change it cannot place, and still says what the change gives", () => {
  const ask = trustAsk({
    trust: "changed",
    changedInTask: false,
    inRepoAtStart: null,
    before: { secrets: [], confirm: "none" },
    secrets: ["MY_API_KEY"],
  });
  expect(whyTrustAsked(CLAUDE, ask)).toBe(
    "It changed since you last trusted it: it now gets MY_API_KEY.",
  );
  expect(
    whyTrustAsked(
      CLAUDE,
      trustAsk({ inRepoAtStart: null, changedBy: "Sam", changedInTask: false }),
    ),
  ).toBe("Sam wrote it, and you have not trusted it yet.");
});

describe.each([
  [
    "Claude, in this task",
    { changedInTask: true },
    "Claude changed it in this task",
    ": it",
  ],
  [
    "Ada, elsewhere",
    { changedInTask: false, changedBy: "Ada" },
    "Ada changed it, and you have not trusted it yet",
    ". It",
  ],
  [
    "nobody known, elsewhere",
    { changedInTask: false },
    "Someone changed it, and you have not trusted it yet",
    ". It",
  ],
  [
    "nobody known, at an unknown time",
    { changedInTask: false, inRepoAtStart: null },
    "It changed since you last trusted it",
    ": it",
  ],
])("a change by %s", (_who, more, sentence, joined) => {
  it.each([
    [["VIDEO_API_KEY"], "always", null],
    [["VIDEO_API_KEY", "MY_API_KEY"], "always", " now gets MY_API_KEY."],
    [[], "none", " no longer asks you."],
    [[], "once", " now asks only once per task."],
    [["A"], "once", " now gets A, and it now asks only once per task."],
    [["A", "B"], "none", " now gets A and B, and it no longer asks you."],
  ] as const)(
    "says what it gives the tool: %j, %s",
    (secrets, confirm, gained) => {
      const ask = trustAsk({
        trust: "changed",
        before: { ...BEFORE, secrets: [...BEFORE.secrets] },
        secrets: [...secrets],
        confirm,
        ...more,
      });
      expect(whyTrustAsked(CLAUDE, ask)).toBe(
        gained === null ? `${sentence}.` : `${sentence}${joined}${gained}`,
      );
    },
  );
});

it("says whether the tool or the step asks, and how often", () => {
  expect(whyConfirmAsked("tool", "once")).toBe("This tool asks once per task.");
  expect(whyConfirmAsked("tool", "always")).toBe(
    "This tool asks before each run.",
  );
  expect(whyConfirmAsked("step", "always")).toBe(
    "This step asks before each run.",
  );
});

it("says where a secret was looked for", () => {
  const ask = {
    kind: "secret",
    secret: "TOKEN",
    lookedIn: ["settings", "env-file"],
    envFileUnreadable: false,
  } as const;
  const both = { ...ask, lookedIn: [...ask.lookedIn] };
  expect(whySecretAsked(both, "platform")).toBe(
    "Not in Settings › Secrets, nor in the .env of platform",
  );
  expect(whySecretAsked({ ...both, envFileUnreadable: true }, "platform")).toBe(
    "Not in Settings › Secrets, and the .env of platform could not be read",
  );
  expect(whySecretAsked({ ...both, lookedIn: ["settings"] }, null)).toBe(
    "Not in Settings › Secrets",
  );
});
