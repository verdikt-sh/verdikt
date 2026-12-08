import {
  containerIdOf,
  cpuTicks,
} from "@repo/core/modules/load/adapters/process-usage/procfs-process-usage.client";
import { describe, expect, it } from "vitest";

describe("cpuTicks", () => {
  it("adds the user and system ticks of a stat line, whatever the command name holds", () => {
    const stat =
      "4242 (node (worker) x) S 1 4242 4242 0 -1 4194304 100 0 0 0 250 50 0 0 20 0 1 0 1000 0 0";

    expect(cpuTicks(stat)).toBe(300);
  });
});

describe("containerIdOf", () => {
  const ID = "1d655080254792ddfd657f72c5cbf6f18bc9cde62e0c30ea1f1be1485b1e2789";

  it("finds the container a cgroup v2 path names, under systemd or cgroupfs", () => {
    expect(containerIdOf(`0::/system.slice/docker-${ID}.scope\n`)).toBe(ID);
    expect(containerIdOf(`0::/docker/${ID}\n`)).toBe(ID);
  });

  it("finds the container a cgroup v1 hierarchy names", () => {
    expect(
      containerIdOf(
        `12:pids:/docker/${ID}\n11:memory:/docker/${ID}\n0::/system.slice/containerd.service\n`,
      ),
    ).toBe(ID);
  });

  it("names no container for a process of the machine itself", () => {
    expect(
      containerIdOf("0::/user.slice/user-1000.slice/session-2.scope\n"),
    ).toBeNull();
    expect(containerIdOf("")).toBeNull();
  });
});
