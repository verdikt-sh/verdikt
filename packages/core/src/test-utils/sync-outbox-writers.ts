import type { SyncOutbox, SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "@repo/core/modules/shareable-document/database/document/document.repository.port";
import {
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";

export interface WriteContext {
  bed: DocumentBed;
  outbox: SyncOutbox;
  index: number;
  writer: SyncWriter;
  signal: AbortSignal;
}

export type Writer = (context: WriteContext) => Promise<string>;

export type Rewriter = (context: WriteContext) => Promise<void>;

export const SOLO_WRITER: SyncWriter = {
  orgId: "0193f5a0-7c1e-7a00-8000-0000000000aa",
  owner: "0193f5a0-7c1e-7a00-8000-0000000000ab",
};

export function createTaskOf(
  { bed, writer }: { bed: DocumentBed; writer: SyncWriter },
  task: { index: number; title: string },
): Promise<void> {
  return writer === SOLO_WRITER
    ? bed.createTask(task)
    : bed.createTask({ ...task, orgId: writer.orgId });
}

interface ScannedDocument {
  taskId: string;
  name: string;
}

async function scannedDocument(
  bed: DocumentBed,
  { taskId, name }: ScannedDocument,
): Promise<string | null> {
  const rows = await bed.module
    .get<symbol, DocumentRepositoryPort>(DOCUMENT_REPOSITORY)
    .findByTask(taskId);
  return rows.find(({ path }) => path.endsWith(`/${name}`))?.id ?? null;
}

export function documentWriter(extra: string | null, watched: boolean): Writer {
  return async ({ bed, index, writer, signal }) => {
    const taskId = documentTaskId(index);
    await createTaskOf(
      { bed, writer },
      { index, title: `Document ${String(index)}` },
    );
    if (extra !== null) {
      bed.disk.writeFile({
        path: `${bed.taskFolderOf(`document-${String(index)}`)}/${extra}`,
        content: `<p>Document ${String(index)}</p>`,
      });
    }
    const scanned = { taskId, name: extra ?? "task.md" };
    await bed.shareable.scan(taskId);
    await bed.shareable.inventory({ ...writer, since: null });
    const id = await scannedDocument(bed, scanned);
    if (id === null) {
      throw new Error(`no document was scanned for ${taskId}`);
    }
    if (watched) {
      const watching = bed.documents.watchList(
        { taskId, after: 0 },
        { signal },
      );
      await watching[Symbol.asyncIterator]().next();
    }
    bed.clock.advance(1000);
    return id;
  };
}

export function documentRewriter(extra: string | null): Rewriter {
  const edits = new Map<number, number>();
  return async ({ bed, index, writer }) => {
    const slug = `document-${String(index)}`;
    const edit = (edits.get(index) ?? 0) + 1;
    edits.set(index, edit);
    bed.disk.writeFile({
      path: `${bed.taskFolderOf(slug)}/${extra ?? "task.md"}`,
      content: `<p>Document ${String(index)}</p>${"<p>Edited.</p>".repeat(edit)}`,
    });
    await bed.shareable.scan(documentTaskId(index));
    await bed.shareable.inventory({ ...writer, since: null });
    bed.clock.advance(1000);
  };
}
