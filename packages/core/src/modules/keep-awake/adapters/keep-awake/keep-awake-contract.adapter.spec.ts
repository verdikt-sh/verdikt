import { DelegatedKeepAwakeAdapter } from "@repo/core/modules/keep-awake/adapters/keep-awake/delegated-keep-awake.adapter";
import { FakeKeepAwakeAdapter } from "@repo/core/modules/keep-awake/adapters/keep-awake/fake-keep-awake.adapter";
import type { KeepAwakePort } from "@repo/core/modules/keep-awake/adapters/keep-awake/keep-awake.port";
import { describe, expect, it } from "vitest";

interface KeptAwake {
  port: KeepAwakePort;
  told: () => readonly boolean[];
}

function delegated(): KeptAwake {
  const told: boolean[] = [];
  return {
    port: new DelegatedKeepAwakeAdapter((isAwake) => {
      told.push(isAwake);
    }),
    told: () => told,
  };
}

function fake(): KeptAwake {
  const port = new FakeKeepAwakeAdapter();
  return { port, told: () => port.told };
}

describe.each([
  ["DelegatedKeepAwakeAdapter", delegated],
  ["FakeKeepAwakeAdapter", fake],
])("%s", (_name, make) => {
  it("asks nothing of the computer on its own", () => {
    expect(make().told()).toEqual([]);
  });

  it("hands on at once each word on whether the computer stays awake, in order", () => {
    const { port, told } = make();

    port.set(true);
    port.set(false);
    port.set(true);

    expect(told()).toEqual([true, false, true]);
  });
});
