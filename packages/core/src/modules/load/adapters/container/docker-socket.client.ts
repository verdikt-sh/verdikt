import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  dockerConfigSchema,
  dockerContextMetaSchema,
} from "@repo/core/modules/load/adapters/container/docker-engine.schema";

export interface DockerEnvironment {
  home: string;
  dockerHost: string | null;
  dockerContext: string | null;
  xdgRuntimeDir: string | null;
}

export interface DockerFiles {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string | null>;
}

const UNIX = "unix://";
const DEFAULT_CONTEXT = "default";

export const NODE_DOCKER_FILES: DockerFiles = {
  exists: async (path) => {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  },
  read: async (path) => {
    try {
      return await readFile(path, "utf8");
    } catch {
      return null;
    }
  },
};

function parsed(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function socketOf(host: string): string | null {
  return host.startsWith(UNIX) ? host.slice(UNIX.length) : null;
}

async function contextName(
  env: DockerEnvironment,
  files: DockerFiles,
): Promise<string | null> {
  if (env.dockerContext !== null) return env.dockerContext;
  const config = dockerConfigSchema.safeParse(
    parsed(await files.read(join(env.home, ".docker", "config.json"))),
  );
  return config.success ? (config.data.currentContext ?? null) : null;
}

async function contextHost(
  name: string,
  { files, home }: { files: DockerFiles; home: string },
): Promise<string | null> {
  const id = createHash("sha256").update(name).digest("hex");
  const meta = dockerContextMetaSchema.safeParse(
    parsed(
      await files.read(
        join(home, ".docker", "contexts", "meta", id, "meta.json"),
      ),
    ),
  );
  return meta.success ? meta.data.Endpoints.docker.Host : null;
}

function knownSockets(env: DockerEnvironment): string[] {
  return [
    join(env.home, ".docker", "run", "docker.sock"),
    join(env.home, ".orbstack", "run", "docker.sock"),
    join(env.home, ".colima", "default", "docker.sock"),
    "/var/run/docker.sock",
    ...(env.xdgRuntimeDir === null
      ? []
      : [join(env.xdgRuntimeDir, "docker.sock")]),
  ];
}

export async function resolveDockerSocket(
  env: DockerEnvironment,
  files: DockerFiles,
): Promise<string | null> {
  if (env.dockerHost !== null) return socketOf(env.dockerHost);
  const name = await contextName(env, files);
  if (name !== null && name !== DEFAULT_CONTEXT) {
    const host = await contextHost(name, { files, home: env.home });
    if (host !== null) return socketOf(host);
  }
  for (const socket of knownSockets(env)) {
    if (await files.exists(socket)) return socket;
  }
  return null;
}
