import { FakeSystemAdapter } from "@repo/core/modules/system/adapters/system/fake-system.adapter";
import { NodeSystemAdapter } from "@repo/core/modules/system/adapters/system/node-system.adapter";
import type { SystemPort } from "@repo/core/modules/system/adapters/system/system.port";
import { describe, expect, it } from "vitest";

describe.each([
  {
    name: "NodeSystemAdapter",
    create: (): SystemPort => new NodeSystemAdapter("linux"),
  },
  {
    name: "FakeSystemAdapter",
    create: (): SystemPort => new FakeSystemAdapter(),
  },
])("$name keeps the system port's contract", ({ create }) => {
  it("describes the kind of machine: its chip, cores, memory and operating system", () => {
    const machine = create().describeMachine();

    expect(machine.chip).not.toBe("");
    expect(machine.cores).toBeGreaterThan(0);
    expect(machine.memoryBytes).toBeGreaterThan(0);
    expect(machine.os).not.toBe("");
    expect(machine.osVersion).not.toBe("");
  });
});
