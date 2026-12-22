import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type {
  DefinedRoute,
  FrozenScript,
  NotifyScript,
  OutputDeclaration,
  SnapshotNotify,
  SnapshotOutput,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { McpServer } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

@Injectable()
export class FrozenStepDomainService {
  public routeOf(route: DefinedRoute | null): StepRoute | null {
    if (route === null) {
      return null;
    }
    const { answer, next, max } = route;
    return { answer, next, max };
  }

  public scriptAt(
    path: string,
    scripts: ReadonlyMap<string, FrozenScript>,
  ): FrozenScript {
    const script = scripts.get(path);
    if (script === undefined) {
      throw new ArgumentInvalidException(
        `the script ./${path} of a flow was not read at its launch`,
      );
    }
    return script;
  }

  public notifyOf(
    notify: NotifyScript | null,
    scripts: ReadonlyMap<string, FrozenScript>,
  ): SnapshotNotify | null {
    if (notify === null) {
      return null;
    }
    return {
      script: this.scriptAt(notify.path, scripts),
      with: notify.with,
      secrets: notify.secrets,
    };
  }

  public outputsOf(
    outputs: readonly OutputDeclaration[] | null,
    scripts: ReadonlyMap<string, FrozenScript>,
  ): SnapshotOutput[] | null {
    return (
      outputs?.map((output) => ({
        ...output,
        refresh:
          output.refresh === null
            ? null
            : this.scriptAt(output.refresh, scripts),
      })) ?? null
    );
  }

  public serverOf(
    name: string,
    servers: ReadonlyMap<string, McpServer>,
  ): McpServer {
    const server = servers.get(name) ?? null;
    if (server === null) {
      throw new ArgumentInvalidException(
        `the MCP server ${name} of a flow was not declared at its launch`,
      );
    }
    return server;
  }
}
