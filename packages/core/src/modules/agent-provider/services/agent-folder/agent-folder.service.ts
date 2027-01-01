import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  AGENT_PROVIDERS,
  type AgentProviderPort,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";

@Injectable()
export class AgentFolderService implements OnModuleInit {
  public constructor(
    @Inject(AGENT_PROVIDERS)
    private readonly providers: readonly AgentProviderPort[],
    private readonly storage: DeviceStorageService,
  ) {}

  public onModuleInit(): void {
    for (const { description, sessions } of this.providers) {
      const conversation = sessions?.conversation ?? null;
      if (conversation === null) {
        continue;
      }
      this.storage.registerAgentFolder({
        agent: description.id,
        measure: async () => {
          const path = conversation.folder();
          const sizes = await this.storage.bytesOf([path]);
          return { path, bytes: sizes.get(path) ?? 0 };
        },
      });
    }
  }
}
