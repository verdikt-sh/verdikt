import { failureOf } from "@repo/host/command/command-failure";
import type { CommandOutput } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import type { DocumentBytes, FileContent } from "@repo/sdk";

interface PrintedFile {
  readonly path: string;
  readonly mediaType: string | null;
  readonly bytes: Uint8Array;
}

const READ_AS_TEXT = new TextDecoder("utf-8", { fatal: true });

function textOf(bytes: Uint8Array): string | null {
  try {
    return READ_AS_TEXT.decode(bytes);
  } catch {
    return null;
  }
}

async function bytesOf(
  read: DocumentBytes,
  path: string,
): Promise<PrintedFile> {
  if (read === null) {
    throw new CommandRefusal({
      code: "COMMAND.DOCUMENT_UNREAD",
      message: `"${path}" cannot be read any more.`,
      help: "verdikt document list",
    });
  }
  return {
    path,
    mediaType: read.mediaType,
    bytes: new Uint8Array(await read.file.arrayBuffer()),
  };
}

export interface FileReading {
  readonly path: string;
  readonly asText: () => Promise<Pick<
    FileContent,
    "content" | "tooLarge"
  > | null>;
  readonly asBytes: () => Promise<DocumentBytes>;
}

async function drawn({
  path,
  asBytes,
}: Pick<FileReading, "path" | "asBytes">): Promise<DocumentBytes> {
  try {
    return await asBytes();
  } catch (error) {
    if (failureOf(error).code !== "DOCUMENT.NOT_DRAWN") {
      throw error;
    }
    throw new CommandRefusal({
      code: "DOCUMENT.NOT_DRAWN",
      message: `"${path}" holds neither text, an image nor a PDF: it is not printed.`,
      help: "Read it where it is: verdikt task show gives the folder",
    });
  }
}

export async function printedFile({
  path,
  asText,
  asBytes,
}: FileReading): Promise<CommandOutput> {
  const read = await asText();
  if (read?.tooLarge === true) {
    throw new CommandRefusal({
      code: "DOCUMENT.TOO_LARGE_TO_SHOW",
      message: `"${path}" is too large to print.`,
      help: "Read it where it is: verdikt task show gives the folder",
    });
  }
  return typeof read?.content === "string"
    ? printed({
        path,
        mediaType: null,
        bytes: new TextEncoder().encode(read.content),
      })
    : printed(await bytesOf(await drawn({ path, asBytes }), path));
}

function printed({ path, mediaType, bytes }: PrintedFile): CommandOutput {
  const content = textOf(bytes);
  return {
    data: {
      path,
      mediaType,
      size: bytes.byteLength,
      content,
      base64: content === null ? Buffer.from(bytes).toString("base64") : null,
    },
    text: content ?? "",
    bytes,
  };
}
