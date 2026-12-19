import { z } from "zod";

const ID = z.union([z.string(), z.number()]);

const MESSAGE = z.looseObject({
  id: ID.optional(),
  method: z.string().optional(),
});

const PARSE_ERROR = -32_700;
const METHOD_NOT_FOUND = -32_601;
const INTERNAL_ERROR = -32_603;

export const MCP_EXCHANGE_TIMEOUT_MS = 10 * 60 * 1000;

export interface McpStdioExchangeOptions {
  write: (text: string) => void;
  timeoutMs?: number;
}

function errorLine(
  id: string | number | null,
  { code, message }: { code: number; message: string },
): string {
  return JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } });
}

interface Message extends z.output<typeof MESSAGE> {
  line: string;
}

function messageOf(text: string): Message | null {
  try {
    const parsed: unknown = JSON.parse(text);
    const read = MESSAGE.safeParse(parsed);
    return read.success ? { ...read.data, line: JSON.stringify(parsed) } : null;
  } catch {
    return null;
  }
}

export class McpStdioExchange {
  private readonly decoder = new TextDecoder();
  private readonly pending = new Map<string, (line: string) => void>();
  private buffer = "";
  private over = false;

  public constructor(private readonly options: McpStdioExchangeOptions) {}

  public exchange(text: string): Promise<string | null> {
    const message = messageOf(text);
    if (message === null) {
      return Promise.resolve(
        errorLine(null, { code: PARSE_ERROR, message: "Parse error" }),
      );
    }
    const { id, method } = message;
    if (id === undefined || method === undefined) {
      this.send(message);
      return Promise.resolve(null);
    }
    if (this.over) {
      return Promise.resolve(this.endedLine(id));
    }
    return new Promise((resolve) => {
      const key = JSON.stringify(id);
      const timer = setTimeout(() => {
        this.pending.delete(key);
        resolve(
          errorLine(id, {
            code: INTERNAL_ERROR,
            message: "The MCP server did not answer in time.",
          }),
        );
      }, this.options.timeoutMs ?? MCP_EXCHANGE_TIMEOUT_MS);
      this.pending.set(key, (line) => {
        clearTimeout(timer);
        resolve(line);
      });
      this.send(message);
    });
  }

  public received(bytes: Uint8Array): void {
    this.buffer += this.decoder.decode(bytes, { stream: true });
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    for (const line of lines) {
      this.line(line.trim());
    }
  }

  public ended(): void {
    this.over = true;
    for (const [key, answer] of this.pending) {
      answer(this.endedLine(ID.parse(JSON.parse(key))));
    }
    this.pending.clear();
  }

  private line(line: string): void {
    const message = line === "" ? null : messageOf(line);
    if (message?.id === undefined) {
      return;
    }
    if (message.method !== undefined) {
      this.options.write(
        `${errorLine(message.id, { code: METHOD_NOT_FOUND, message: "Method not found" })}\n`,
      );
      return;
    }
    const key = JSON.stringify(message.id);
    const answer = this.pending.get(key);
    this.pending.delete(key);
    answer?.(line);
  }

  private send(message: Message): void {
    this.options.write(`${message.line}\n`);
  }

  private endedLine(id: string | number): string {
    return errorLine(id, {
      code: INTERNAL_ERROR,
      message: "The MCP server ended.",
    });
  }
}
