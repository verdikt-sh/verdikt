import { Module } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeMcpAuthorizationAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-authorization/fake-mcp-authorization.adapter";
import {
  MCP_AUTHORIZATION_PORT,
  type McpAuthorizationPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-authorization/mcp-authorization.port";
import { SdkMcpAuthorizationAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-authorization/sdk-mcp-authorization.adapter";
import { InMemoryMcpDiskAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-disk/in-memory-mcp-disk.adapter";
import {
  MCP_DISK_PORT,
  type McpDiskPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-disk/mcp-disk.port";
import { NodeMcpDiskAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-disk/node-mcp-disk.adapter";
import { FakeMcpGatewayAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-gateway/fake-mcp-gateway.adapter";
import {
  MCP_GATEWAY_PORT,
  type McpGatewayPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-gateway/mcp-gateway.port";
import { NodeHttpMcpGatewayAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-gateway/node-http-mcp-gateway.adapter";
import { FakeMcpRedirectAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-redirect/fake-mcp-redirect.adapter";
import {
  MCP_REDIRECT_PORT,
  type McpRedirectPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-redirect/mcp-redirect.port";
import { NodeHttpMcpRedirectAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-redirect/node-http-mcp-redirect.adapter";
import { McpApprovalDomainService } from "@repo/core/modules/mcp-server/domain/services/mcp-approval/mcp-approval.domain-service";
import { McpCatalogDomainService } from "@repo/core/modules/mcp-server/domain/services/mcp-catalog/mcp-catalog.domain-service";
import { McpServerService } from "@repo/core/modules/mcp-server/mcp-server.service";
import { McpApprovalService } from "@repo/core/modules/mcp-server/services/mcp-approval/mcp-approval.service";
import { McpGrantService } from "@repo/core/modules/mcp-server/services/mcp-grant/mcp-grant.service";
import { McpSignInService } from "@repo/core/modules/mcp-server/services/mcp-sign-in/mcp-sign-in.service";
import { CoreOrganisationPluginModule } from "@repo/core/modules/organisation-plugin/organisation-plugin.module";
import { CoreTrustModule } from "@repo/core/modules/trust/trust.module";

@Module({
  imports: [
    CoreOrganisationPluginModule,
    CoreFlowSecretModule,
    CoreTrustModule,
  ],
  providers: [
    {
      provide: MCP_DISK_PORT,
      useFactory: (config: CoreConfigService): McpDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryMcpDiskAdapter()
          : new NodeMcpDiskAdapter(),
      inject: [CoreConfigService],
    },
    {
      provide: MCP_GATEWAY_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): McpGatewayPort =>
        config.getAdapterMode() === "fake"
          ? new FakeMcpGatewayAdapter()
          : new NodeHttpMcpGatewayAdapter(logging),
      inject: [CoreConfigService, LoggingService],
    },
    {
      provide: MCP_AUTHORIZATION_PORT,
      useFactory: (
        config: CoreConfigService,
        clock: ClockService,
      ): McpAuthorizationPort => {
        const now = (): number => clock.now().getTime();
        return config.getAdapterMode() === "fake"
          ? new FakeMcpAuthorizationAdapter(now)
          : new SdkMcpAuthorizationAdapter({ now, fetch: globalThis.fetch });
      },
      inject: [CoreConfigService, ClockService],
    },
    {
      provide: MCP_REDIRECT_PORT,
      useFactory: (config: CoreConfigService): McpRedirectPort =>
        config.getAdapterMode() === "fake"
          ? new FakeMcpRedirectAdapter()
          : new NodeHttpMcpRedirectAdapter(),
      inject: [CoreConfigService],
    },
    McpCatalogDomainService,
    McpApprovalDomainService,
    McpApprovalService,
    McpSignInService,
    McpGrantService,
    McpServerService,
  ],
  exports: [McpServerService],
})
export class CoreMcpServerModule {}
