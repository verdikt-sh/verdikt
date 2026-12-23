import type { SecretFilePort } from "@repo/core/modules/flow-secret/adapters/secret-file/secret-file.port";

export class InMemorySecretFileAdapter implements SecretFilePort {
  private text: string | null = null;

  public constructor(
    private readonly path = "/fake/home/.config/verdikt/secrets.env",
  ) {}

  public location(): string {
    return this.path;
  }

  public read(): Promise<string | null> {
    return Promise.resolve(this.text);
  }

  public replace(text: string): Promise<void> {
    return this.write(text);
  }

  public write(text: string): Promise<void> {
    this.text = text;
    return Promise.resolve();
  }
}
