import { createHash } from "node:crypto";

import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { z } from "zod";

import type {
  HostRefusal,
  UpdateFailure,
  UpdateRun,
} from "~/server-update/domain/server-update.types";
import type { UpdateVersionVO } from "~/server-update/domain/update-version.vo";

import { CloudRunRefusal } from "./cloud-run-refusal";
import type { ServerUpdatePort } from "./server-update.port";

const GOOGLE_API = "https://run.googleapis.com";
const GOOGLE_METADATA = "http://metadata.google.internal";
const CALL_TIMEOUT_MS = 10_000;
const WHOLE_TRAFFIC = 100;
const NOT_FOUND = 404;
const LATEST_REVISION = "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST";

const VERSION_ANNOTATION = "verdikt.sh/version";
const MANIFEST_TYPES = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");

const OFFICIAL_IMAGE =
  /^([a-z0-9-]+-docker\.pkg\.dev)((?:\/[a-z0-9._-]+){2,3}\/verdikt-sh\/verdikt-server)(?::([\w][\w.-]{0,127})|@(sha256:[0-9a-f]{64}))$/;

const REFUSALS_BY_STATUS: Readonly<Record<number, HostRefusal>> = {
  401: "not-allowed",
  403: "not-allowed",
  409: "running",
  412: "running",
};

const FAILURES_BY_REASON: Readonly<Record<string, UpdateFailure>> = {
  CONTAINER_MISSING: "image-missing",
  CONTAINER_PERMISSION_DENIED: "image-missing",
};

const containerSchema = z.looseObject({ image: z.string() });

const cloudRunServiceSchema = z.object({
  etag: z.string().optional(),
  updateTime: z.coerce.date().optional(),
  reconciling: z.boolean().default(false),
  terminalCondition: z
    .object({
      state: z.string().optional(),
      reason: z.string().optional(),
      revisionReason: z.string().optional(),
    })
    .default({}),
  traffic: z
    .array(
      z.object({
        type: z.string().optional(),
        percent: z.number().default(0),
      }),
    )
    .default([]),
  template: z.looseObject({
    annotations: z.record(z.string(), z.string()).default({}),
    containers: z.array(containerSchema).min(1),
  }),
});

type CloudRunService = z.infer<typeof cloudRunServiceSchema>;

const tokenSchema = z.object({ access_token: z.string().min(1) });

const placeSchema = z
  .string()
  .regex(/^projects\/\d+\/regions\/[a-z0-9-]+$/)
  .transform((region) => region.replace("/regions/", "/locations/"));

export interface CloudRunServerUpdateOptions {
  service: string;
  logger: Pick<LoggerPort, "info" | "warn">;
  apiOrigin?: string;
  metadataOrigin?: string;
  registryOrigin?: string;
  timeoutMs?: number;
}

interface Access {
  url: string;
  token: string;
}

interface OfficialImage {
  image: string;
  host: string;
  path: string;
  version: string;
  digest: string | null;
}

function officialImageOf({ template }: CloudRunService): OfficialImage | null {
  for (const { image } of template.containers) {
    const [, host = null, path = null, tag = null, digest = null] =
      OFFICIAL_IMAGE.exec(image) ?? [];
    const version = tag ?? template.annotations[VERSION_ANNOTATION] ?? null;
    if (host !== null && path !== null && version !== null) {
      return { image, host, path, version, digest };
    }
  }
  return null;
}

function followsLatest({ traffic }: CloudRunService): boolean {
  return (
    traffic.length === 0 ||
    traffic.some(
      ({ type, percent }) =>
        type === LATEST_REVISION && percent === WHOLE_TRAFFIC,
    )
  );
}

function failureOf({ terminalCondition }: CloudRunService): UpdateFailure {
  const { reason = "", revisionReason = "" } = terminalCondition;
  return (
    FAILURES_BY_REASON[reason] ??
    FAILURES_BY_REASON[revisionReason] ??
    "not-ready"
  );
}

export class CloudRunServerUpdateAdapter implements ServerUpdatePort {
  public readonly way = "cloud-run";

  public constructor(private readonly options: CloudRunServerUpdateOptions) {}

  public async start(version: UpdateVersionVO): Promise<HostRefusal | null> {
    try {
      return await this.replaceImage(version);
    } catch (error) {
      this.options.logger.warn("Cloud Run did not take the update", {
        err: error,
      });
      return error instanceof CloudRunRefusal
        ? (REFUSALS_BY_STATUS[error.status] ?? "host-unreachable")
        : "host-unreachable";
    }
  }

  public async read(): Promise<UpdateRun | null> {
    const service = await this.service(await this.access());
    const official = officialImageOf(service);
    if (official === null) {
      return null;
    }
    const run = {
      version: official.version,
      digest: official.digest,
      startedAt: service.updateTime ?? null,
      failure: null,
    };
    if (service.reconciling) {
      return { ...run, state: "updating" };
    }
    return service.terminalCondition.state === "CONDITION_FAILED"
      ? { ...run, state: "failed", failure: failureOf(service) }
      : { ...run, state: "done" };
  }

  private async replaceImage(
    version: UpdateVersionVO,
  ): Promise<HostRefusal | null> {
    const access = await this.access();
    const service = await this.service(access);
    const official = officialImageOf(service);
    if (official === null) {
      return "other-image";
    }
    if (service.reconciling) {
      return "running";
    }
    if (!followsLatest(service)) {
      return "pinned";
    }
    const { revision: _named, ...template } = service.template;
    const digest = await this.digestOf(official, { version, access });
    if (digest === null) {
      return "version-refused";
    }
    this.options.logger.info("the image of the update was resolved", {
      version: version.toString(),
      digest,
    });
    const image = `${official.host}${official.path}@${digest}`;
    const annotations = {
      ...template.annotations,
      [VERSION_ANNOTATION]: version.toString(),
    };
    const containers = template.containers.map((container) =>
      container.image === official.image ? { ...container, image } : container,
    );
    const url = new URL(access.url);
    url.searchParams.set("updateMask", "template");
    url.searchParams.set("forceNewRevision", "true");
    await this.answered(
      fetch(url, {
        ...this.request(access.token),
        method: "PATCH",
        body: JSON.stringify({
          etag: service.etag,
          template: { ...template, annotations, containers },
        }),
      }),
    );
    return null;
  }

  private async digestOf(
    { host, path }: OfficialImage,
    { version, access }: { version: UpdateVersionVO; access: Access },
  ): Promise<string | null> {
    const origin = this.options.registryOrigin ?? `https://${host}`;
    const response = await fetch(
      `${origin}/v2${path}/manifests/${version.toString()}`,
      {
        headers: {
          authorization: `Bearer ${access.token}`,
          accept: MANIFEST_TYPES,
        },
        redirect: "error",
        signal: this.deadline(),
      },
    );
    if (response.status === NOT_FOUND) {
      return null;
    }
    const manifest = Buffer.from(await response.arrayBuffer());
    if (!response.ok) {
      throw new CloudRunRefusal(response.status, manifest.toString("utf8"));
    }
    return `sha256:${createHash("sha256").update(manifest).digest("hex")}`;
  }

  private async service({ url, token }: Access): Promise<CloudRunService> {
    return cloudRunServiceSchema.parse(
      JSON.parse(await this.answered(fetch(url, this.request(token)))),
    );
  }

  private async access(): Promise<Access> {
    const [region, token] = await Promise.all([
      this.metadata("instance/region"),
      this.metadata("instance/service-accounts/default/token"),
    ]);
    const place = placeSchema.parse(region.trim());
    const origin = this.options.apiOrigin ?? GOOGLE_API;
    return {
      url: `${origin}/v2/${place}/services/${encodeURIComponent(this.options.service)}`,
      token: tokenSchema.parse(JSON.parse(token)).access_token,
    };
  }

  private metadata(path: string): Promise<string> {
    const origin = this.options.metadataOrigin ?? GOOGLE_METADATA;
    return this.answered(
      fetch(`${origin}/computeMetadata/v1/${path}`, {
        headers: { "metadata-flavor": "Google" },
        redirect: "error",
        signal: this.deadline(),
      }),
    );
  }

  private request(token: string): RequestInit {
    return {
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      redirect: "error",
      signal: this.deadline(),
    };
  }

  private deadline(): AbortSignal {
    return AbortSignal.timeout(this.options.timeoutMs ?? CALL_TIMEOUT_MS);
  }

  private async answered(call: Promise<Response>): Promise<string> {
    const response = await call;
    const text = await response.text();
    if (!response.ok) {
      throw new CloudRunRefusal(response.status, text);
    }
    return text;
  }
}
