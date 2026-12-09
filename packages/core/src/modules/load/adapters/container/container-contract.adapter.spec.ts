import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  ContainerPort,
  ContainerUsage,
  ContainerView,
} from "@repo/core/modules/load/adapters/container/container.port";
import { DockerEngineContainerAdapter } from "@repo/core/modules/load/adapters/container/docker-engine-container.adapter";
import { NODE_DOCKER_FILES } from "@repo/core/modules/load/adapters/container/docker-socket.client";
import { FakeContainerAdapter } from "@repo/core/modules/load/adapters/container/fake-container.adapter";
import { afterEach, describe, expect, it } from "vitest";

const MIB = 1024 * 1024;

const WEB_ID = "1d6550802547";
const DB_ID = "9f2e4b1c7a30";

const CONTAINERS_JSON = [
  {
    Id: WEB_ID,
    Names: ["/shop-web-1"],
    Labels: {
      "com.docker.compose.project": "shop",
      "com.docker.compose.project.working_dir": "/work/shop",
      "com.docker.compose.project.config_files":
        "/work/shop/compose.yml,/work/shop/compose.dev.yml",
    },
    Mounts: [
      { Type: "bind", Source: "/work/shop/src", Destination: "/app/src" },
      { Type: "volume", Name: "shop_data", Source: "/var/lib/docker/x" },
    ],
    Ports: [
      { IP: "127.0.0.1", PrivatePort: 3000, PublicPort: 4301, Type: "tcp" },
      { PrivatePort: 9229, Type: "tcp" },
    ],
    State: "running",
  },
  { Id: DB_ID, Names: ["/db"], Labels: {}, Mounts: [], Ports: [] },
];

const WEB: ContainerView = {
  id: WEB_ID,
  composeWorkingDir: "/work/shop",
  composeConfigFiles: ["/work/shop/compose.yml", "/work/shop/compose.dev.yml"],
  bindSources: ["/work/shop/src"],
  publicPorts: [4301],
};

const DB: ContainerView = {
  id: DB_ID,
  composeWorkingDir: null,
  composeConfigFiles: [],
  bindSources: [],
  publicPorts: [],
};

const STATS: Record<string, unknown> = {
  [WEB_ID]: {
    cpu_stats: { cpu_usage: { total_usage: 1_569_683_941_000 } },
    memory_stats: {
      usage: 180 * MIB,
      stats: { inactive_file: 20 * MIB, anon: 150 * MIB },
    },
  },
  [DB_ID]: {
    cpu_stats: { cpu_usage: { total_usage: 42_000_000 } },
    memory_stats: {
      usage: 64 * MIB,
      stats: { total_inactive_file: 4 * MIB, cache: 10 * MIB },
    },
  },
};

const WEB_USAGE: ContainerUsage = {
  id: WEB_ID,
  cpuNs: 1_569_683_941_000,
  memoryBytes: 160 * MIB,
};

const DB_USAGE: ContainerUsage = {
  id: DB_ID,
  cpuNs: 42_000_000,
  memoryBytes: 60 * MIB,
};

type Answer = (path: string) => { status: number; body: string } | "silent";

function cannedEngine(path: string): ReturnType<Answer> {
  if (path === "/containers/json") {
    return { status: 200, body: JSON.stringify(CONTAINERS_JSON) };
  }
  const stats =
    /^\/containers\/(\w+)\/stats\?stream=false&one-shot=true$/u.exec(path);
  const answer = stats === null ? undefined : STATS[stats[1] ?? ""];
  return answer === undefined
    ? { status: 404, body: '{"message":"No such container"}' }
    : { status: 200, body: JSON.stringify(answer) };
}

interface Engine {
  socket: string;
  close: () => Promise<void>;
}

const opened: (() => Promise<void>)[] = [];

async function folder(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "verdikt-docker-"));
  opened.push(() => rm(path, { recursive: true, force: true }));
  return path;
}

async function engine(answer: Answer): Promise<Engine> {
  const socket = join(await folder(), "docker.sock");
  const server: Server = createServer((request, response) => {
    const answered = answer(request.url ?? "");
    if (answered === "silent") return;
    response.writeHead(answered.status, {
      "content-type": "application/json",
    });
    response.end(answered.body);
  });
  await new Promise<void>((resolve) => {
    server.listen(socket, resolve);
  });
  const close = async (): Promise<void> => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  };
  opened.push(close);
  return { socket, close };
}

function adapterAt(socket: string, timeoutMs = 2000): ContainerPort {
  return new DockerEngineContainerAdapter({
    environment: () => ({
      home: "/nowhere",
      dockerHost: `unix://${socket}`,
      dockerContext: null,
      xdgRuntimeDir: null,
    }),
    files: NODE_DOCKER_FILES,
    timeoutMs,
  });
}

afterEach(async () => {
  for (const close of opened.splice(0).toReversed()) {
    await close();
  }
});

describe.each([
  {
    name: "DockerEngineContainerAdapter",
    create: async (): Promise<ContainerPort> =>
      adapterAt((await engine(cannedEngine)).socket),
  },
  {
    name: "FakeContainerAdapter",
    create: (): Promise<ContainerPort> => {
      const fake = new FakeContainerAdapter();
      fake.run(WEB, WEB_USAGE);
      fake.run(DB, DB_USAGE);
      return Promise.resolve(fake);
    },
  },
])("$name keeps the container port's contract", ({ create }) => {
  it("lists the running containers with their compose folder and files, bind mounts and published ports", async () => {
    const port = await create();

    await expect(port.list()).resolves.toEqual([WEB, DB]);
  });

  it("reads each container's cumulative CPU time and its memory without the inactive file cache", async () => {
    const port = await create();

    await expect(port.usage([WEB_ID, DB_ID])).resolves.toEqual([
      WEB_USAGE,
      DB_USAGE,
    ]);
  });

  it("leaves out a container that is gone", async () => {
    const port = await create();

    await expect(port.usage(["0000deadbeef", WEB_ID])).resolves.toEqual([
      WEB_USAGE,
    ]);
  });
});

describe("DockerEngineContainerAdapter when Docker does not answer", () => {
  it("is unreachable when the socket does not exist", async () => {
    const port = adapterAt(join(await folder(), "docker.sock"));

    await expect(port.list()).resolves.toBe("unreachable");
    await expect(port.usage([WEB_ID])).resolves.toEqual([]);
  });

  it("is unreachable when nothing listens on the socket's path", async () => {
    const socket = join(await folder(), "docker.sock");
    await writeFile(socket, "");

    await expect(adapterAt(socket).list()).resolves.toBe("unreachable");
  });

  it("is unreachable when the daemon never answers", async () => {
    const { socket } = await engine(() => "silent");

    await expect(adapterAt(socket, 50).list()).resolves.toBe("unreachable");
  });

  it("is unreachable when the answer is not a list of containers, or an error", async () => {
    const malformed = await engine(() => ({ status: 200, body: "{oops" }));
    const failing = await engine(() => ({ status: 500, body: "{}" }));

    await expect(adapterAt(malformed.socket).list()).resolves.toBe(
      "unreachable",
    );
    await expect(adapterAt(failing.socket).list()).resolves.toBe("unreachable");
  });

  it("is unreachable through a host that is not a unix socket", async () => {
    const port = new DockerEngineContainerAdapter({
      environment: () => ({
        home: "/nowhere",
        dockerHost: "tcp://127.0.0.1:2375",
        dockerContext: null,
        xdgRuntimeDir: null,
      }),
      files: NODE_DOCKER_FILES,
    });

    await expect(port.list()).resolves.toBe("unreachable");
  });

  it("reaches Docker again once it answers, keeping no failure for good", async () => {
    const socket = join(await folder(), "docker.sock");
    const port = adapterAt(socket);
    await expect(port.list()).resolves.toBe("unreachable");

    const server = createServer((request, response) => {
      const answered = cannedEngine(request.url ?? "");
      if (answered === "silent") return;
      response.writeHead(answered.status);
      response.end(answered.body);
    });
    await new Promise<void>((resolve) => {
      server.listen(socket, resolve);
    });
    opened.push(
      () =>
        new Promise<void>((resolve) => {
          server.close(() => {
            resolve();
          });
        }),
    );

    await expect(port.list()).resolves.toEqual([WEB, DB]);
  });
});

describe("DockerEngineContainerAdapter, light on Docker", () => {
  it("reuses its list of the containers for a few seconds", async () => {
    let lists = 0;
    let now = 0;
    const { socket } = await engine((path) => {
      if (path === "/containers/json") lists += 1;
      return cannedEngine(path);
    });
    const port = new DockerEngineContainerAdapter({
      environment: () => ({
        home: "/nowhere",
        dockerHost: `unix://${socket}`,
        dockerContext: null,
        xdgRuntimeDir: null,
      }),
      files: NODE_DOCKER_FILES,
      listReuseMs: 10_000,
      now: () => now,
    });

    await port.list();
    now = 9999;
    await expect(port.list()).resolves.toEqual([WEB, DB]);
    expect(lists).toBe(1);

    now = 10_000;
    await port.list();
    expect(lists).toBe(2);
  });

  it("asks Docker for at most four containers' stats at once", async () => {
    let inFlight = 0;
    let most = 0;
    const socket = join(await folder(), "docker.sock");
    const server = createServer((_request, response) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      setTimeout(() => {
        inFlight -= 1;
        response.writeHead(200);
        response.end(JSON.stringify(STATS[WEB_ID]));
      }, 20);
    });
    await new Promise<void>((resolve) => {
      server.listen(socket, resolve);
    });
    opened.push(
      () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => {
            resolve();
          });
        }),
    );

    const usages = await adapterAt(socket).usage(
      Array.from({ length: 10 }, (_, index) => `c${String(index)}`),
    );

    expect(usages).toHaveLength(10);
    expect(most).toBe(4);
  });
});
