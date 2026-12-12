import {
  GenericContainer,
  type StartedTestContainer,
  Wait,
} from "testcontainers";
import { z } from "zod";

const IMAGE =
  "fsouza/fake-gcs-server:1.56.1@sha256:797ce226d62f947c009dc40246b30cfb456b8473d8241407f9d6f2c04e4d69ef";

const PORT = 4443;

const objectsSchema = z.object({
  items: z.array(z.object({ name: z.string() })).default([]),
});

export class FakeGcs {
  public constructor(private readonly container: StartedTestContainer) {}

  public endpoint(): string {
    return `http://127.0.0.1:${String(this.container.getMappedPort(PORT))}`;
  }

  public async createBucket(name: string): Promise<void> {
    const response = await fetch(`${this.endpoint()}/storage/v1/b`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!response.ok) {
      throw new Error(
        `the fake Google Cloud Storage refused the bucket ${name}: ${await response.text()}`,
      );
    }
  }

  public async objectsOf(bucket: string): Promise<string[]> {
    const response = await fetch(`${this.endpoint()}/storage/v1/b/${bucket}/o`);
    return objectsSchema
      .parse(await response.json())
      .items.map(({ name }) => name);
  }

  public async stop(): Promise<void> {
    await this.container.stop();
  }
}

export async function startFakeGcs(): Promise<FakeGcs> {
  const container = await new GenericContainer(IMAGE)
    .withCommand([
      "-scheme",
      "http",
      "-backend",
      "memory",
      "-port",
      String(PORT),
    ])
    .withExposedPorts(PORT)
    .withWaitStrategy(Wait.forHttp("/_internal/healthcheck", PORT))
    .start();
  return new FakeGcs(container);
}
