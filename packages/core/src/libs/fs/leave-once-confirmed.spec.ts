import {
  leaveOnceConfirmed,
  type SetAsideOutcome,
} from "@repo/core/libs/fs/leave-once-confirmed";
import { describe, expect, it } from "vitest";

interface Case {
  name: string;
  aside: SetAsideOutcome;
  refusal: string | null;
  said: string | null;
}

function filesOf(aside: SetAsideOutcome, done: string[]) {
  const step = (name: string) => () => {
    done.push(name);
    return Promise.resolve();
  };
  return {
    setAside: async () => {
      await step("set aside")();
      return aside;
    },
    putBack: step("put back"),
    drop: step("drop"),
  };
}

describe("leaveOnceConfirmed", () => {
  it.each<Case>([
    { name: "confirmed", aside: "set-aside", refusal: null, said: null },
    { name: "refused", aside: "set-aside", refusal: "no", said: "no" },
    { name: "changed", aside: "changed", refusal: null, said: "changed" },
    {
      name: "stuck",
      aside: { stuck: new Error("busy") },
      refusal: null,
      said: "cannot-set-aside",
    },
  ])("answers what became of files $name", async (one) => {
    const { name, aside, refusal, said } = one;
    const done: string[] = [];
    const stuck: unknown[] = [];

    await expect(
      leaveOnceConfirmed(filesOf(aside, done), {
        confirm: () => Promise.resolve(refusal),
        stuck: (error) => stuck.push(error),
      }),
    ).resolves.toBe(said);

    expect(stuck).toHaveLength(name === "stuck" ? 1 : 0);
    expect(done).toEqual(
      {
        confirmed: ["set aside", "drop"],
        refused: ["set aside", "put back"],
      }[name] ?? ["set aside"],
    );
  });

  it("puts the files back when the last look breaks", async () => {
    const done: string[] = [];

    await expect(
      leaveOnceConfirmed(filesOf("set-aside", done), {
        confirm: () => Promise.reject(new Error("the server broke")),
        stuck: () => undefined,
      }),
    ).rejects.toThrow("the server broke");

    expect(done).toEqual(["set aside", "put back"]);
  });
});
