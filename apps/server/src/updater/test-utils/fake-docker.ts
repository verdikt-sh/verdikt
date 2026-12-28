import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { json } from "node:stream/consumers";

import { z } from "zod";

const PROJECT = "northwind";
const NAME = "northwind-server-1";
const REGISTRY = "ghcr.io/verdikt-sh/verdikt-server";
const INSTALLED = "verdikt-server:installed";
const OLD_ID = "a".repeat(64);

const createdSchema = z.object({
  Image: z.string(),
  Env: z.array(z.string()).default([]),
  Labels: z.record(z.string(), z.string()).default({}),
  HostConfig: z.record(z.string(), z.unknown()).default({}),
  NetworkingConfig: z.object({
    EndpointsConfig: z.record(
      z.string(),
      z.object({ Aliases: z.array(z.string()).default([]) }),
    ),
  }),
});

const connectSchema = z.object({
  Container: z.string(),
  EndpointConfig: z.object({ Aliases: z.array(z.string()).default([]) }),
});

type Endpoints = Record<string, { Aliases: string[] }>;

export interface FakeContainer {
  id: string;
  name: string;
  imageId: string;
  reference: string;
  hostname: string;
  env: string[];
  labels: Record<string, string>;
  hostConfig: Record<string, unknown>;
  networks: Endpoints;
  status: string;
  health: string;
  restarts: number;
}

interface FakeAnswer {
  status: number;
  body: unknown;
}

const DONE: FakeAnswer = { status: 204, body: null };
const MISSING: FakeAnswer = { status: 404, body: { message: "no such" } };

function imageIdOf(version: string): string {
  return `sha256:${version}`;
}

export function digestOf(version: string): string {
  return `sha256:${createHash("sha256").update(version).digest("hex")}`;
}

function imageEnv(version: string): string[] {
  return ["PATH=/bin", "PORT=3000", `VERDIKT_APP_VERSION=${version}`];
}

export class FakeDocker {
  public readonly asked: string[] = [];
  public readonly published = new Map<string, string>();
  public readonly broken = new Set<string>();
  public bootsAlone = true;
  public movesAfterResolve: string | null = null;
  public containers: FakeContainer[] = [];
  readonly #images = new Map<string, string>();
  readonly #digests = new Map<string, string>();
  readonly #server: Server;
  #created = 0;

  public constructor(private readonly directory: string) {
    this.#server = createServer((request, response) => {
      void this.answer(request).then(({ status, body }) => {
        response
          .writeHead(status, { "content-type": "application/json" })
          .end(body === null ? null : JSON.stringify(body));
      });
    });
  }

  public async listen(): Promise<void> {
    this.#server.listen(this.socketPath());
    await once(this.#server, "listening");
  }

  public install(reference: string, version: string): void {
    this.#images.set(reference, version);
  }

  public project(): string {
    return PROJECT;
  }

  public socketPath(): string {
    return join(this.directory, "d.sock");
  }

  public publish(version: string, holds = version): void {
    this.published.set(version, holds);
  }

  public installed(): string | null {
    return this.#images.get(INSTALLED) ?? null;
  }

  public server(): FakeContainer | null {
    return this.containers.find(({ name }) => name === NAME) ?? null;
  }

  public settleBoot(): void {
    for (const container of this.containers) {
      if (container.status === "running" && container.health === "starting") {
        this.boot(container);
      }
    }
  }

  public async close(): Promise<void> {
    this.#server.closeAllConnections();
    this.#server.close();
    await once(this.#server, "close");
    await rm(this.directory, { recursive: true, force: true });
  }

  private boot(container: FakeContainer): void {
    if (this.broken.has(container.imageId.slice("sha256:".length))) {
      container.status = "restarting";
      container.restarts += 1;
      container.health = "unhealthy";
    } else {
      container.health = "healthy";
    }
  }

  private async answer(request: IncomingMessage): Promise<FakeAnswer> {
    const url = new URL(request.url ?? "/", "http://docker");
    const path = decodeURIComponent(url.pathname).replace(/^\/v1\.47/, "");
    this.asked.push(`${request.method ?? ""} ${path}`);
    const [, kind = "", ...rest] = path.split("/");
    if (kind === "version") {
      return { status: 200, body: { ApiVersion: "1.55" } };
    }
    if (kind === "distribution") {
      return this.resolve(rest.join("/"));
    }
    if (kind === "images") {
      return this.images(rest.join("/"), url.searchParams);
    }
    if (kind === "networks") {
      const { Container, EndpointConfig } = connectSchema.parse(
        await json(request),
      );
      const [network = ""] = rest;
      const joined = this.containers.find(({ id }) => id === Container);
      if (joined !== undefined) {
        joined.networks[network] = EndpointConfig;
      }
      return { status: 200, body: null };
    }
    if (rest[0] === "json") {
      return {
        status: 200,
        body: this.containers.map(({ id }) => ({ Id: id })),
      };
    }
    if (rest[0] === "create") {
      return this.create(
        url.searchParams.get("name") ?? "",
        createdSchema.parse(await json(request)),
      );
    }
    return this.act({
      method: request.method ?? "",
      id: rest[0] ?? "",
      action: rest[1] ?? "",
      name: url.searchParams.get("name") ?? "",
    });
  }

  private resolve(path: string): FakeAnswer {
    const version = path.slice(`${REGISTRY}:`.length, -"/json".length);
    const holds = this.published.get(version);
    if (holds === undefined) {
      return MISSING;
    }
    const digest = digestOf(holds);
    this.#digests.set(digest, holds);
    this.published.set(version, this.movesAfterResolve ?? holds);
    return { status: 200, body: { Descriptor: { digest } } };
  }

  private images(path: string, query: URLSearchParams): FakeAnswer {
    if (path === "create") {
      const asked = query.get("tag") ?? "";
      const holds = this.#digests.get(asked) ?? this.published.get(asked);
      if (query.get("fromImage") !== REGISTRY || holds === undefined) {
        return MISSING;
      }
      this.#images.set(`${REGISTRY}@${asked}`, holds);
      return { status: 200, body: { status: "Pull complete" } };
    }
    const cut = path.lastIndexOf("/");
    const name = path.slice(0, cut);
    const version = name.startsWith("sha256:")
      ? name.slice("sha256:".length)
      : (this.#images.get(name) ?? null);
    if (version === null) {
      return MISSING;
    }
    if (path.slice(cut) === "/tag") {
      this.#images.set(
        `${query.get("repo") ?? ""}:${query.get("tag") ?? ""}`,
        version,
      );
      return { status: 201, body: null };
    }
    return {
      status: 200,
      body: { Id: imageIdOf(version), Config: { Env: imageEnv(version) } },
    };
  }

  private create(
    name: string,
    asked: z.infer<typeof createdSchema>,
  ): FakeAnswer {
    if (this.containers.some((container) => container.name === name)) {
      return { status: 409, body: { message: "the name is taken" } };
    }
    const version = this.#images.get(asked.Image) ?? "";
    this.#created += 1;
    const id = String(this.#created).repeat(64).slice(0, 64);
    this.containers.push({
      id,
      name,
      imageId: imageIdOf(version),
      reference: asked.Image,
      hostname: id.slice(0, 12),
      env: [...imageEnv(version), ...asked.Env],
      labels: asked.Labels,
      hostConfig: asked.HostConfig,
      networks: asked.NetworkingConfig.EndpointsConfig,
      status: "created",
      health: "starting",
      restarts: 0,
    });
    return { status: 201, body: { Id: id } };
  }

  private act({
    method,
    id,
    action,
    name,
  }: {
    method: string;
    id: string;
    action: string;
    name: string;
  }): FakeAnswer {
    const container = this.containers.find((one) => one.id === id);
    if (container === undefined) {
      return MISSING;
    }
    if (method === "DELETE") {
      this.containers = this.containers.filter((one) => one !== container);
      return DONE;
    }
    if (action === "json") {
      return { status: 200, body: this.inspected(container) };
    }
    if (action === "rename") {
      container.name = name;
    }
    if (action === "stop") {
      container.status = "exited";
    }
    if (action === "start" && container.status !== "running") {
      container.status = "running";
      container.health = "starting";
      if (this.bootsAlone) {
        this.boot(container);
      }
    }
    return DONE;
  }

  private inspected(container: FakeContainer): unknown {
    return {
      Id: container.id,
      Name: `/${container.name}`,
      Image: container.imageId,
      RestartCount: container.restarts,
      State: {
        Status: container.status,
        Health: { Status: container.health },
      },
      Config: {
        Image: container.reference,
        Hostname: container.hostname,
        Env: container.env,
        Labels: container.labels,
      },
      HostConfig: container.hostConfig,
      NetworkSettings: { Networks: container.networks },
    };
  }
}

export async function openFakeDocker({
  version = "0.8.0",
  reference = INSTALLED,
}: {
  version?: string;
  reference?: string;
} = {}): Promise<FakeDocker> {
  const docker = new FakeDocker(await mkdtemp(join(tmpdir(), "vk-docker-")));
  docker.install(reference, version);
  docker.containers.push({
    id: OLD_ID,
    name: NAME,
    imageId: imageIdOf(version),
    reference,
    hostname: OLD_ID.slice(0, 12),
    env: [...imageEnv(version), "LOG_LEVEL=debug"],
    labels: {
      "com.docker.compose.project": PROJECT,
      "com.docker.compose.service": "server",
      "com.docker.compose.oneoff": "False",
      "com.docker.compose.image": imageIdOf(version),
    },
    hostConfig: { Binds: ["blob-data:/var/lib/verdikt/blobs:rw"] },
    networks: {
      northwind_default: { Aliases: ["server", OLD_ID.slice(0, 12)] },
      northwind_updates: { Aliases: ["server"] },
    },
    status: "running",
    health: "healthy",
    restarts: 0,
  });
  await docker.listen();
  return docker;
}
