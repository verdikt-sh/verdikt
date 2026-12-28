import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { json } from "node:stream/consumers";

import { z } from "zod";

import { originOf } from "~/updater/test-utils/origin-of";

const TOKEN = "a-metadata-token";
const SERVICE_PATH =
  "/v2/projects/1234/locations/europe-west1/services/verdikt";
const MANIFEST_PATH =
  /^\/v2\/a-project\/ghcr\/verdikt-sh\/verdikt-server\/manifests\/(.+)$/;
const REVISION = "verdikt-00001-abc";

const patchSchema = z.object({
  etag: z.string(),
  template: z.looseObject({
    revision: z.string().optional(),
    containers: z.array(z.looseObject({ image: z.string() })),
  }),
});

type Template = z.infer<typeof patchSchema>["template"];

interface FakeAnswer {
  status: number;
  body: unknown;
}

function manifestOf(version: string): string {
  return JSON.stringify({ schemaVersion: 2, version });
}

export function digestOf(version: string): string {
  const hash = createHash("sha256").update(manifestOf(version)).digest("hex");
  return `sha256:${hash}`;
}

export class FakeCloudRun {
  public readonly patches: { query: string; template: Template }[] = [];
  public refusesWith: number | null = null;
  public traffic: unknown[] = [
    { type: "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST", percent: 100 },
  ];
  readonly #published = new Set(["0.9.0"]);
  #template: Template;
  #reconciling = false;
  #condition: Record<string, string> = { state: "CONDITION_SUCCEEDED" };
  readonly #server: Server;

  public constructor(image: string) {
    this.#template = {
      revision: REVISION,
      serviceAccount: "verdikt@a-project.iam.gserviceaccount.com",
      containers: [
        {
          image,
          env: [{ name: "LOG_LEVEL", value: "info" }],
          resources: { limits: { memory: "1Gi" } },
        },
      ],
    };
    this.#server = createServer((request, response) => {
      void this.answer(request).then(({ status, body }) => {
        response
          .writeHead(status)
          .end(typeof body === "string" ? body : JSON.stringify(body));
      });
    });
  }

  public async listen(): Promise<void> {
    this.#server.listen(0, "127.0.0.1");
    await once(this.#server, "listening");
  }

  public origin(): string {
    return originOf(this.#server);
  }

  public publish(version: string): void {
    this.#published.add(version);
  }

  public settle(condition: Record<string, string>): void {
    this.#reconciling = false;
    this.#condition = condition;
  }

  public close(): void {
    this.#server.closeAllConnections();
    this.#server.close();
  }

  private async answer(request: IncomingMessage): Promise<FakeAnswer> {
    const url = new URL(request.url ?? "/", "http://google");
    const metadata = "/computeMetadata/v1/instance/";
    if (url.pathname.startsWith(metadata)) {
      if (request.headers["metadata-flavor"] !== "Google") {
        return { status: 403, body: "" };
      }
      return {
        status: 200,
        body: url.pathname.endsWith("/region")
          ? "projects/1234/regions/europe-west1"
          : { access_token: TOKEN, expires_in: 3599 },
      };
    }
    if (request.headers.authorization !== `Bearer ${TOKEN}`) {
      return { status: 401, body: {} };
    }
    const [, version = null] = MANIFEST_PATH.exec(url.pathname) ?? [];
    if (version !== null) {
      return this.#published.has(version)
        ? { status: 200, body: manifestOf(version) }
        : { status: 404, body: {} };
    }
    if (url.pathname !== SERVICE_PATH) {
      return { status: 404, body: {} };
    }
    if (request.method === "PATCH") {
      if (this.refusesWith !== null) {
        return { status: this.refusesWith, body: {} };
      }
      const { template } = patchSchema.parse(await json(request));
      this.patches.push({ query: url.search, template });
      this.#template = template;
      this.#reconciling = true;
      this.#condition = { state: "CONDITION_RECONCILING" };
      return { status: 200, body: { name: "operations/1" } };
    }
    return {
      status: 200,
      body: {
        etag: "an-etag",
        updateTime: "2026-07-01T10:00:00.123456Z",
        reconciling: this.#reconciling,
        terminalCondition: this.#condition,
        traffic: this.traffic,
        template: this.#template,
      },
    };
  }
}

export async function openFakeCloudRun(
  image = "europe-west1-docker.pkg.dev/a-project/ghcr/verdikt-sh/verdikt-server:0.8.0",
): Promise<FakeCloudRun> {
  const cloudRun = new FakeCloudRun(image);
  await cloudRun.listen();
  return cloudRun;
}
