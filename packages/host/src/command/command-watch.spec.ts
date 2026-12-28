import {
  afterEachChange,
  type Change,
  merged,
} from "@repo/host/command/command-watch";
import { expect, it } from "vitest";

function silentUntil(end: Promise<void>): Change {
  return {
    [Symbol.asyncIterator]: () => ({
      next: async () => {
        await end;
        return { done: true, value: undefined };
      },
    }),
  };
}

it("prints again only what a change of its streams moved", async () => {
  let count = 0;
  const pieces = afterEachChange({
    changes: [
      (async function* () {
        yield 1;
        count = 1;
        yield 2;
        yield 3;
      })(),
    ],
    read: () => Promise.resolve({ data: { count }, text: String(count) }),
  });

  const seen: string[] = [];
  for await (const { text } of pieces) {
    seen.push(text);
  }

  expect(seen).toEqual(["0", "1"]);
});

it("reads two streams as one, and closes both when it is left", async () => {
  const closed: string[] = [];
  async function* told(name: string, last: Promise<void>) {
    try {
      yield name;
      await last;
    } finally {
      closed.push(name);
    }
  }
  const { promise: end, resolve } = Promise.withResolvers<void>();
  const seen: string[] = [];
  for await (const word of merged([told("one", end), told("two", end)])) {
    seen.push(word);
    if (seen.length === 2) {
      resolve();
      break;
    }
  }
  expect(seen.toSorted()).toEqual(["one", "two"]);
  expect(closed.toSorted()).toEqual(["one", "two"]);
});

it("reads again by itself, for what no stream tells", async () => {
  const { promise: end, resolve } = Promise.withResolvers<void>();
  let title = "Fix the login";
  const pieces = afterEachChange({
    changes: [silentUntil(end)],
    againMs: 5,
    read: () => Promise.resolve({ data: { title }, text: title }),
  });

  await expect(pieces.next()).resolves.toMatchObject({
    value: { text: "Fix the login" },
  });
  title = "Fix the sign-in";

  await expect(pieces.next()).resolves.toMatchObject({
    value: { text: "Fix the sign-in" },
  });
  resolve();
  await pieces.return(undefined);
});
