import { Inject, Injectable } from "@nestjs/common";
import {
  SYSTEM_PORT,
  type SystemMachine,
  type SystemOwner,
  type SystemPort,
} from "@repo/core/modules/system/adapters/system/system.port";

@Injectable()
export class SystemService {
  private readyAfterMs: number | null = null;

  public constructor(
    @Inject(SYSTEM_PORT) private readonly system: SystemPort,
  ) {}

  public markReady(): number {
    this.readyAfterMs ??= this.system.elapsedMs();
    return this.readyAfterMs;
  }

  public parentPid(): number {
    return this.system.describeProcess().parentPid;
  }

  public machine(): SystemMachine {
    return this.system.describeMachine();
  }

  public owner(): Promise<SystemOwner> {
    return this.system.describeOwner();
  }

  public bootMs(): number | null {
    return this.readyAfterMs;
  }
}
