import { Global, Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { NodeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/node-shell-environment.adapter";
import {
  SHELL_ENVIRONMENT_PORT,
  type ShellEnvironmentPort,
} from "@repo/core/modules/shell-environment/adapters/shell-environment/shell-environment.port";
import {
  LAST_RESORT_SHELLS,
  ShellEnvironmentService,
} from "@repo/core/modules/shell-environment/shell-environment.service";

function createShellEnvironmentAdapter(
  config: CoreConfigService,
): ShellEnvironmentPort {
  return config.getAdapterMode() === "fake"
    ? new FakeShellEnvironmentAdapter()
    : new NodeShellEnvironmentAdapter({
        launchEnv: process.env,
        lastResortShell: LAST_RESORT_SHELLS[config.getHostPlatform()],
      });
}

@Global()
@Module({
  providers: [
    {
      provide: SHELL_ENVIRONMENT_PORT,
      useFactory: createShellEnvironmentAdapter,
      inject: [CoreConfigService],
    },
    ShellEnvironmentService,
  ],
  exports: [ShellEnvironmentService],
})
export class CoreShellEnvironmentModule {}
