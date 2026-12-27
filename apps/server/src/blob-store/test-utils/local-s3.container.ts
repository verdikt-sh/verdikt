import { AwsClient } from "aws4fetch";
import {
  GenericContainer,
  type StartedTestContainer,
  Wait,
} from "testcontainers";

const IMAGE =
  "versity/versitygw:v1.12.0@sha256:6c597c8e9f7aa4ea25ebc1c414349949d1b385a08eac84705e1ec2a876bb8158";

const PORT = 7070;

const REGION = "auto";

const ACCESS_KEY_ID = "local-access-key";

const SECRET_ACCESS_KEY = "local-secret-of-a-bucket-on-this-machine";

const LISTED_KEY = /<Key>([^<]+)<\/Key>/gu;

interface LocalS3Settings extends Record<string, string> {
  VERDIKT_S3_ENDPOINT: string;
  VERDIKT_S3_BUCKET: string;
  VERDIKT_S3_ACCESS_KEY_ID: string;
  VERDIKT_S3_SECRET_ACCESS_KEY: string;
}

export class LocalS3 {
  readonly #client = new AwsClient({
    service: "s3",
    region: REGION,
    accessKeyId: ACCESS_KEY_ID,
    secretAccessKey: SECRET_ACCESS_KEY,
    retries: 0,
  });

  public constructor(private readonly container: StartedTestContainer) {}

  public endpoint(): string {
    return `http://127.0.0.1:${String(this.container.getMappedPort(PORT))}`;
  }

  public settingsFor(bucket: string): LocalS3Settings {
    return {
      VERDIKT_S3_ENDPOINT: this.endpoint(),
      VERDIKT_S3_BUCKET: bucket,
      VERDIKT_S3_ACCESS_KEY_ID: ACCESS_KEY_ID,
      VERDIKT_S3_SECRET_ACCESS_KEY: SECRET_ACCESS_KEY,
    };
  }

  public async createBucket(name: string): Promise<void> {
    await this.ask(name, {
      method: "PUT",
      body: `<CreateBucketConfiguration><LocationConstraint>${REGION}</LocationConstraint></CreateBucketConfiguration>`,
    });
  }

  public async objectsOf(bucket: string): Promise<string[]> {
    const page = await this.ask(`${bucket}/?list-type=2`);
    return [...(await page.text()).matchAll(LISTED_KEY)].map(
      (match) => match[1] ?? "",
    );
  }

  public async read(bucket: string, key: string): Promise<Uint8Array> {
    const answer = await this.ask(`${bucket}/${key}`);
    return new Uint8Array(await answer.arrayBuffer());
  }

  public async stop(): Promise<void> {
    await this.container.stop();
  }

  private async ask(
    path: string,
    request: { method: string; body?: string } = { method: "GET" },
  ): Promise<Response> {
    const answer = await this.#client.fetch(
      `${this.endpoint()}/${path}`,
      request,
    );
    if (!answer.ok) {
      throw new Error(
        `the local S3 refused ${request.method} ${path}: ${await answer.text()}`,
      );
    }
    return answer;
  }
}

export async function startLocalS3(): Promise<LocalS3> {
  const container = await new GenericContainer(IMAGE)
    .withEnvironment({
      ROOT_ACCESS_KEY: ACCESS_KEY_ID,
      ROOT_SECRET_KEY: SECRET_ACCESS_KEY,
    })
    .withCommand(["--region", REGION, "--health", "/health", "posix", "/tmp"])
    .withExposedPorts(PORT)
    .withWaitStrategy(Wait.forHttp("/health", PORT))
    .start();
  return new LocalS3(container);
}
