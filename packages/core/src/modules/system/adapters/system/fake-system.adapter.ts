import type {
  SystemMachine,
  SystemOwner,
  SystemPort,
  SystemProcess,
} from "@repo/core/modules/system/adapters/system/system.port";

export class FakeSystemAdapter implements SystemPort {
  public elapsed = 42;
  public machine: SystemMachine = {
    chip: "Fake M1",
    cores: 8,
    memoryBytes: 17_179_869_184,
    os: "darwin",
    osVersion: "24.1.0",
  };

  public owner: SystemOwner = {
    home: "/Users/alex",
    user: "alex",
    deviceName: "alexs-mbp",
    osName: "macOS 15.1",
  };

  public constructor(
    private readonly process: SystemProcess = {
      pid: 4242,
      parentPid: 4241,
      platform: "fake",
      startedAt: "2026-01-01T00:00:00.000Z",
    },
  ) {}

  public describeProcess(): SystemProcess {
    return this.process;
  }

  public describeMachine(): SystemMachine {
    return this.machine;
  }

  public describeOwner(): Promise<SystemOwner> {
    return Promise.resolve(this.owner);
  }

  public elapsedMs(): number {
    return this.elapsed;
  }
}
