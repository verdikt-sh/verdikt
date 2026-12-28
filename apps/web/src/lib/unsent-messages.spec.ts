import { expect, it } from "vitest";

import { unsentReasonText } from "~/lib/unsent-messages";

const HOST = {
  server: "verdikt.northwind.dev",
  organisation: "Northwind",
  offline: false,
};

it("says Verdikt keeps trying only when it does", () => {
  const item = {
    reason: "server-error",
    deleted: false,
    retryable: true,
    tooLarge: null,
  } as const;

  expect(unsentReasonText({ ...item, retries: true }, HOST)).toBe(
    "The server could not save it. Verdikt keeps trying.",
  );
  expect(unsentReasonText({ ...item, retries: false }, HOST)).toBe(
    "The server could not save it.",
  );
});

it("names the server, and warns that what was deleted is still visible", () => {
  expect(
    unsentReasonText(
      {
        reason: "not-owner",
        deleted: true,
        retries: false,
        retryable: true,
        tooLarge: null,
      },
      HOST,
    ),
  ).toBe(
    "Your team can still see it. It belongs to another member on verdikt.northwind.dev.",
  );
});

it("says offline in place of the reason when the change leaves by itself, and beside it when it does not", () => {
  const offline = { ...HOST, offline: true };

  expect(
    unsentReasonText(
      {
        reason: "timeout",
        deleted: false,
        retries: true,
        retryable: true,
        tooLarge: null,
      },
      offline,
    ),
  ).toBe("You are offline. It leaves when the server is back.");
  expect(
    unsentReasonText(
      {
        reason: "too-large",
        deleted: false,
        retries: false,
        retryable: true,
        tooLarge: null,
      },
      offline,
    ),
  ).toBe("It is too large to send. Make it shorter. You are offline.");
});

it.each([
  [1024 * 1024, "It is 3 MB, over the 1 MB Northwind keeps."],
  [3 * 1024 * 1024 - 1, "It is just over the 3 MB Northwind keeps."],
  [null, "It is 3 MB, more than Northwind keeps."],
])(
  "says what a document over a limit of %s weighs, and what to do",
  (maxBytes, said) => {
    expect(
      unsentReasonText(
        {
          reason: "too-large",
          deleted: false,
          retries: false,
          retryable: false,
          tooLarge: { size: 3 * 1024 * 1024, maxBytes },
        },
        { ...HOST, offline: true },
      ),
    ).toBe(`${said} Make it smaller, or ask an admin to raise the limit.`);
  },
);
