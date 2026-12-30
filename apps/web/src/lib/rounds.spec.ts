import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { roundsOf } from "~/lib/rounds";

let stop: AbortController;
let started: PromiseWithResolvers<void>[];
let round: ReturnType<typeof vi.fn<() => Promise<void>>>;

async function settle(at: number): Promise<void> {
  started[at]?.resolve();
  await vi.waitFor(() => Promise.resolve());
}

beforeEach(() => {
  stop = new AbortController();
  started = [];
  round = vi.fn(() => {
    const one = Promise.withResolvers<void>();
    started.push(one);
    return one.promise;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("plays one round for a single ask", async () => {
  const rounds = roundsOf(round, stop.signal);

  rounds.ask();
  expect(round).toHaveBeenCalledOnce();
  await settle(0);
  await rounds.settled();

  expect(round).toHaveBeenCalledOnce();
});

it("follows a round with a single one more, however many times it was asked meanwhile", async () => {
  const rounds = roundsOf(round, stop.signal);

  for (let ask = 0; ask < 30; ask += 1) {
    rounds.ask();
  }
  expect(round).toHaveBeenCalledOnce();
  await settle(0);
  expect(round).toHaveBeenCalledTimes(2);
  await settle(1);
  await rounds.settled();

  expect(round).toHaveBeenCalledTimes(2);
});

it("follows the second round with a third when it was asked during the second", async () => {
  const rounds = roundsOf(round, stop.signal);

  rounds.ask();
  rounds.ask();
  await settle(0);
  rounds.ask();
  await settle(1);

  expect(round).toHaveBeenCalledTimes(3);
});

it("plays the round asked for while another failed, and logs the failure", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const broke = new Error("no host");
  const rounds = roundsOf(round, stop.signal);

  rounds.ask();
  rounds.ask();
  started[0]?.reject(broke);
  await vi.waitFor(() => {
    expect(round).toHaveBeenCalledTimes(2);
  });

  expect(logged.mock.calls).toEqual([
    ["Verdikt could not reread what changed.", broke],
  ]);
});

it("starts no round once the page left", async () => {
  const rounds = roundsOf(round, stop.signal);

  rounds.ask();
  rounds.ask();
  stop.abort();
  await settle(0);
  await rounds.settled();
  rounds.ask();

  expect(round).toHaveBeenCalledOnce();
});
