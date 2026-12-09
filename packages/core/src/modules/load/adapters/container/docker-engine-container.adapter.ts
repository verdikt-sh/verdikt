import { request } from "node:http";
import { homedir } from "node:os";

import { inBatches } from "@repo/core/libs/async/in-batches";
import type {
  ContainerList,
  ContainerPort,
  ContainerUsage,
  ContainerView,
} from "@repo/core/modules/load/adapters/container/container.port";
import {
  type ContainerListAnswer,
  containerListSchema,
  type ContainerStatsAnswer,
  containerStatsSchema,
} from "@repo/core/modules/load/adapters/container/docker-engine.schema";
import {
  type DockerEnvironment,
  type DockerFiles,
  NODE_DOCKER_FILES,
  resolveDockerSocket,
} from "@repo/core/modules/load/adapters/container/docker-socket.client";

const OK = 200;
const DEFAULT_TIMEOUT_MS = 2000;
const WORKING_DIR = "com.docker.compose.project.working_dir";
const CONFIG_FILES = "com.docker.compose.project.config_files";

export interface DockerEngineContainerOptions {
  environment?: () => DockerEnvironment;
  files?: DockerFiles;
  timeoutMs?: number;
  listReuseMs?: number;
  now?: () => number;
}

const STATS_AT_ONCE = 4;

const DEFAULT_LIST_REUSE_MS = 25_000;

function variable(value: string | undefined): string | null {
  return value === undefined || value === "" ? null : value;
}

function processEnvironment(): DockerEnvironment {
  return {
    home: homedir(),
    dockerHost: variable(process.env.DOCKER_HOST),
    dockerContext: variable(process.env.DOCKER_CONTEXT),
    xdgRuntimeDir: variable(process.env.XDG_RUNTIME_DIR),
  };
}

function viewOf(container: ContainerListAnswer[number]): ContainerView {
  const labels = container.Labels ?? {};
  const files = labels[CONFIG_FILES] ?? "";
  return {
    id: container.Id,
    composeWorkingDir: labels[WORKING_DIR] ?? null,
    composeConfigFiles: files === "" ? [] : files.split(","),
    bindSources: (container.Mounts ?? []).flatMap((mount) =>
      mount.Type === "bind" && mount.Source !== undefined ? [mount.Source] : [],
    ),
    publicPorts: (container.Ports ?? []).flatMap((port) =>
      port.PublicPort === undefined ? [] : [port.PublicPort],
    ),
  };
}

function usageOf(id: string, stats: ContainerStatsAnswer): ContainerUsage {
  const memory = stats.memory_stats;
  const inactive =
    memory.stats?.inactive_file ?? memory.stats?.total_inactive_file ?? 0;
  return {
    id,
    cpuNs: stats.cpu_stats.cpu_usage.total_usage,
    memoryBytes: Math.max(0, (memory.usage ?? 0) - inactive),
  };
}

export class DockerEngineContainerAdapter implements ContainerPort {
  private socket: string | null = null;
  private listed: { list: ContainerList; at: number } | null = null;

  public constructor(
    private readonly options: DockerEngineContainerOptions = {},
  ) {}

  public async list(): Promise<ContainerList> {
    const now = (this.options.now ?? Date.now)();
    const reuseMs = this.options.listReuseMs ?? DEFAULT_LIST_REUSE_MS;
    if (this.listed !== null && now - this.listed.at < reuseMs) {
      return this.listed.list;
    }
    const list = await this.listNow();
    this.listed = list === "unreachable" ? null : { list, at: now };
    return list;
  }

  private async listNow(): Promise<ContainerList> {
    this.socket = await this.resolve();
    if (this.socket === null) return "unreachable";
    const answer = containerListSchema.safeParse(
      await this.get(this.socket, "/containers/json"),
    );
    return answer.success ? answer.data.map(viewOf) : "unreachable";
  }

  public async usage(ids: readonly string[]): Promise<ContainerUsage[]> {
    const socket = this.socket ?? (await this.resolve());
    if (socket === null) return [];
    const usages = await inBatches(ids, {
      size: STATS_AT_ONCE,
      map: async (id) => {
        const stats = containerStatsSchema.safeParse(
          await this.get(
            socket,
            `/containers/${encodeURIComponent(id)}/stats?stream=false&one-shot=true`,
          ),
        );
        return stats.success ? usageOf(id, stats.data) : null;
      },
    });
    return usages.filter((usage) => usage !== null);
  }

  private resolve(): Promise<string | null> {
    return resolveDockerSocket(
      (this.options.environment ?? processEnvironment)(),
      this.options.files ?? NODE_DOCKER_FILES,
    );
  }

  private get(socketPath: string, path: string): Promise<unknown> {
    const timeout = this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    return new Promise((resolve) => {
      const asked = request(
        { socketPath, path, method: "GET", timeout },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("error", () => {
            resolve(null);
          });
          response.on("end", () => {
            resolve(
              response.statusCode === OK
                ? parsed(Buffer.concat(chunks).toString("utf8"))
                : null,
            );
          });
        },
      );
      asked.on("timeout", () => {
        asked.destroy();
      });
      asked.on("error", () => {
        resolve(null);
      });
      asked.end();
    });
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
