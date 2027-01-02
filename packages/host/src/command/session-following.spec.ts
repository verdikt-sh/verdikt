import { type AnyRunner, showVerbatim } from "@repo/host/command/command-plan";
import { SessionFollowing } from "@repo/host/command/session-following";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const KEEP = "KeepSessionScreenCommand";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const LONGER_THAN_THE_TEST_MS = 600_000;
const BEFORE_ITS_REPLY = "2020-01-01T00:00:00.000Z";
const SHORT_MS = 120;
const EARLY_TIMER_MS = 2;

describe("SessionFollowing, once the session replied", () => {
  let bed: CommandBed;

  afterEach(async () => {
    await bed.close();
  });

  async function replied(screenKeptAtLatestMs: number): Promise<void> {
    const follow: AnyRunner = {
      plan: async ({ at }) => {
        const following = new SessionFollowing(at, { screenKeptAtLatestMs });
        const { data, text } = await following.settled({
          sessionId: SESSION,
          since: BEFORE_ITS_REPLY,
        });
        return showVerbatim(data, text);
      },
    };
    bed = await bootCommands({ runners: new Map([["session list", follow]]) });
    await bed.createTask({
      id: "0190a3c2-7b1e-7c00-8000-00000000a001",
      sessionId: SESSION,
      prompt: "Fix the login",
    });
  }

  function asked(answer: () => Promise<unknown>) {
    const execute = bed.services.commandBus.execute.bind(
      bed.services.commandBus,
    );
    return vi
      .spyOn(bed.services.commandBus, "execute")
      .mockImplementation((command) =>
        command.constructor.name === KEEP ? answer() : execute(command),
      );
  }

  it("ends as soon as its screen is kept", async () => {
    await replied(LONGER_THAN_THE_TEST_MS);
    const kept = asked(() => Promise.resolve(true));

    const { out } = await bed.run(["session", "list"]);

    expect(out).toContain("finished its reply");
    expect(
      kept.mock.calls.filter(([{ constructor }]) => constructor.name === KEEP),
    ).toEqual([[{ props: { sessionId: SESSION } }]]);
  });

  it.each([
    { when: "has no agent left", answer: () => Promise.resolve(false) },
    {
      when: "cannot be asked",
      answer: () => Promise.reject(new Error("the pty process is gone")),
    },
    {
      when: "never answers",
      answer: () => Promise.withResolvers<never>().promise,
    },
  ])(
    "leaves the time to keep it, and no more, when the session $when",
    async ({ answer }) => {
      await replied(SHORT_MS);
      asked(answer);
      const from = performance.now();

      const { out } = await bed.run(["session", "list"]);

      expect(out).toContain("finished its reply");
      expect(performance.now() - from).toBeGreaterThanOrEqual(
        SHORT_MS - EARLY_TIMER_MS,
      );
    },
  );
});
