import type {
  ConversationFilePort,
  FileSpan,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";

export class InMemoryConversationFileAdapter implements ConversationFilePort {
  private readonly files = new Map<string, Uint8Array>();

  public size(file: string): Promise<number | null> {
    return Promise.resolve(this.files.get(file)?.length ?? null);
  }

  public read(file: string, { start, length }: FileSpan): Promise<Uint8Array> {
    const bytes = this.files.get(file);
    if (bytes === undefined) {
      return Promise.reject(new Error(`no conversation file at ${file}`));
    }
    return Promise.resolve(bytes.slice(start, start + length));
  }

  public write(file: string, bytes: Uint8Array): void {
    this.files.set(file, Uint8Array.from(bytes));
  }

  public append(file: string, bytes: Uint8Array): void {
    const before = this.files.get(file) ?? new Uint8Array();
    const after = new Uint8Array(before.length + bytes.length);
    after.set(before);
    after.set(bytes, before.length);
    this.files.set(file, after);
  }

  public remove(path: string): Promise<void> {
    for (const file of this.files.keys()) {
      if (file === path || file.startsWith(`${path}/`)) {
        this.files.delete(file);
      }
    }
    return Promise.resolve();
  }
}
