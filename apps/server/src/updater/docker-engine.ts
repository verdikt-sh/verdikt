import { request } from "node:http";

import { z } from "zod";

const NOT_FOUND = 404;
const FIRST_ERROR = 400;
const CALL_TIMEOUT_MS = 60_000;
const PULL_TIMEOUT_MS = 20 * 60_000;
const NEWEST_API = "1.47";
const LOGGED_ANSWER_LENGTH = 500;

const labelsSchema = z.record(z.string(), z.string()).nullish();

const containerConfigSchema = z.looseObject({
  Image: z.string(),
  Hostname: z.string().default(""),
  Env: z.array(z.string()).nullish(),
  Labels: labelsSchema,
});

const endpointSchema = z.looseObject({
  Aliases: z.array(z.string()).nullish(),
  IPAMConfig: z.unknown().optional(),
  Links: z.unknown().optional(),
  DriverOpts: z.unknown().optional(),
});

const containerSchema = z.object({
  Id: z.string().min(1),
  Name: z.string(),
  Image: z.string(),
  RestartCount: z.number().default(0),
  State: z.object({
    Status: z.string(),
    Health: z.object({ Status: z.string() }).nullish(),
  }),
  Config: containerConfigSchema,
  HostConfig: z.looseObject({}),
  NetworkSettings: z.object({
    Networks: z.record(z.string(), endpointSchema),
  }),
});

const imageSchema = z.object({
  Id: z.string().min(1),
  Config: z
    .looseObject({
      Env: z.array(z.string()).nullish(),
      Labels: labelsSchema,
    })
    .nullish(),
});

const listedSchema = z.array(z.object({ Id: z.string().min(1) }));

const distributionSchema = z.object({
  Descriptor: z.object({ digest: z.string().regex(/^sha256:[0-9a-f]{64}$/) }),
});

const createdSchema = z.object({ Id: z.string().min(1) });

const versionSchema = z.object({ ApiVersion: z.string() });

const pullLineSchema = z.object({ error: z.string().optional() });

export type DockerContainer = z.infer<typeof containerSchema>;

export type DockerImage = z.infer<typeof imageSchema>;

export type DockerEndpoint = z.infer<typeof endpointSchema>;

export class DockerRefusal extends Error {
  public constructor(
    public readonly status: number,
    answer: string,
  ) {
    super(
      `Docker answered ${String(status)}: ${answer.slice(0, LOGGED_ANSWER_LENGTH)}`,
    );
  }
}

interface DockerRequestOptions {
  method: "GET" | "POST" | "DELETE";
  path: string;
  query?: Readonly<Record<string, string>>;
  body?: unknown;
  timeoutMs?: number;
}

function olderOf(left: string, right: string): string {
  const [leftMajor = 0, leftMinor = 0] = left.split(".").map(Number);
  const [rightMajor = 0, rightMinor = 0] = right.split(".").map(Number);
  return leftMajor - rightMajor || leftMinor - rightMinor
    ? leftMajor < rightMajor ||
      (leftMajor === rightMajor && leftMinor < rightMinor)
      ? left
      : right
    : left;
}

function pullErrorIn(answer: string): string | null {
  for (const line of answer.split("\n")) {
    if (line.trim() === "") {
      continue;
    }
    const { error } = pullLineSchema.parse(JSON.parse(line));
    if (error !== undefined) {
      return error;
    }
  }
  return null;
}

export class DockerEngine {
  #prefix: Promise<string> | null = null;

  public constructor(private readonly socketPath: string) {}

  public async containersOf(
    labels: Readonly<Record<string, string>>,
  ): Promise<DockerContainer[]> {
    const listed = listedSchema.parse(
      await this.json({
        method: "GET",
        path: "/containers/json",
        query: {
          all: "true",
          filters: JSON.stringify({
            label: Object.entries(labels).map(
              ([name, value]) => `${name}=${value}`,
            ),
          }),
        },
      }),
    );
    return Promise.all(listed.map(({ Id }) => this.container(Id)));
  }

  public async container(id: string): Promise<DockerContainer> {
    return containerSchema.parse(
      await this.json({ method: "GET", path: `/containers/${id}/json` }),
    );
  }

  public async image(name: string): Promise<DockerImage> {
    return imageSchema.parse(
      await this.json({
        method: "GET",
        path: `/images/${encodeURIComponent(name)}/json`,
      }),
    );
  }

  public async digestOf(name: string): Promise<string> {
    const { Descriptor } = distributionSchema.parse(
      await this.json({
        method: "GET",
        path: `/distribution/${encodeURIComponent(name)}/json`,
      }),
    );
    return Descriptor.digest;
  }

  public async pull(repository: string, digest: string): Promise<void> {
    const answer = await this.call({
      method: "POST",
      path: "/images/create",
      query: { fromImage: repository, tag: digest },
      timeoutMs: PULL_TIMEOUT_MS,
    });
    const error = pullErrorIn(answer);
    if (error !== null) {
      throw new DockerRefusal(NOT_FOUND, error);
    }
  }

  public async tag(
    image: string,
    { repository, tag }: { repository: string; tag: string },
  ): Promise<void> {
    await this.call({
      method: "POST",
      path: `/images/${encodeURIComponent(image)}/tag`,
      query: { repo: repository, tag },
    });
  }

  public async create(name: string, container: unknown): Promise<string> {
    return createdSchema.parse(
      await this.json({
        method: "POST",
        path: "/containers/create",
        query: { name },
        body: container,
      }),
    ).Id;
  }

  public async connect(
    container: string,
    { network, endpoint }: { network: string; endpoint: DockerEndpoint },
  ): Promise<void> {
    await this.call({
      method: "POST",
      path: `/networks/${encodeURIComponent(network)}/connect`,
      body: { Container: container, EndpointConfig: endpoint },
    });
  }

  public async rename(id: string, name: string): Promise<void> {
    await this.call({
      method: "POST",
      path: `/containers/${id}/rename`,
      query: { name },
    });
  }

  public async start(id: string): Promise<void> {
    await this.call({ method: "POST", path: `/containers/${id}/start` });
  }

  public async stop(id: string): Promise<void> {
    await this.call({
      method: "POST",
      path: `/containers/${id}/stop`,
      query: { t: "30" },
    });
  }

  public async remove(id: string): Promise<void> {
    await this.call({
      method: "DELETE",
      path: `/containers/${id}`,
      query: { force: "true" },
    });
  }

  private async json(asked: DockerRequestOptions): Promise<unknown> {
    return JSON.parse(await this.call(asked));
  }

  private async call(asked: DockerRequestOptions): Promise<string> {
    this.#prefix ??= this.readPrefix();
    try {
      return await this.send({
        ...asked,
        path: `${await this.#prefix}${asked.path}`,
      });
    } catch (error) {
      if (!(error instanceof DockerRefusal)) {
        this.#prefix = null;
      }
      throw error;
    }
  }

  private async readPrefix(): Promise<string> {
    const { ApiVersion } = versionSchema.parse(
      JSON.parse(await this.send({ method: "GET", path: "/version" })),
    );
    return `/v${olderOf(ApiVersion, NEWEST_API)}`;
  }

  private send({
    method,
    path,
    query = {},
    body,
    timeoutMs = CALL_TIMEOUT_MS,
  }: DockerRequestOptions): Promise<string> {
    const search = new URLSearchParams(query).toString();
    const sent = body === undefined ? null : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const call = request(
        {
          socketPath: this.socketPath,
          method,
          path: search === "" ? path : `${path}?${search}`,
          headers: {
            host: "docker",
            ...(sent === null
              ? {}
              : {
                  "content-type": "application/json",
                  "content-length": Buffer.byteLength(sent),
                }),
          },
          signal: AbortSignal.timeout(timeoutMs),
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("error", reject);
          response.on("end", () => {
            const answer = Buffer.concat(chunks).toString("utf8");
            const status = response.statusCode ?? FIRST_ERROR;
            if (status >= FIRST_ERROR) {
              reject(new DockerRefusal(status, answer));
            } else {
              resolve(answer);
            }
          });
        },
      );
      call.on("error", reject);
      call.end(sent);
    });
  }
}
