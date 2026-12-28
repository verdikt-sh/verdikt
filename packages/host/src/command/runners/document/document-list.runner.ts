import {
  archivedDocuments,
  isArchived,
} from "@repo/host/command/archived-reading";
import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { afterEachChange } from "@repo/host/command/command-watch";
import { CommentNames } from "@repo/host/command/comment-names";
import type { DocumentList } from "@repo/sdk";
import {
  filedDocumentIn,
  FIRST_RUN,
  RUN_DOCUMENTS,
  runNumberOf,
  variantPathOf,
} from "@repo/sdk/variant-path";

interface ListedDocument {
  readonly path: string;
  readonly kind: string;
  readonly title: string | null;
  readonly changedAt: string | null;
}

interface DocumentRow extends ListedDocument {
  readonly from: string | null;
  readonly isInVariant: boolean;
}

function writtenBy({ key, slug }: { key: string; slug: string }): string {
  const run = `run ${String(runNumberOf(key))}`;
  return slug === RUN_DOCUMENTS ? run : `variant ${slug}, ${run}`;
}

function filedFrom(name: string): string | null {
  const filed = filedDocumentIn(name);
  return filed === null
    ? null
    : writtenBy({ key: filed.key ?? FIRST_RUN, slug: filed.slug });
}

function rowsOf({ documents, variantDocuments }: DocumentList): DocumentRow[] {
  return [
    ...documents.map((one) => ({
      ...one,
      changedAt: one.modifiedAt,
      from: filedFrom(one.name),
      isInVariant: false,
    })),
    ...variantDocuments.map((one) => {
      const place = variantPathOf(one.path);
      return {
        ...one,
        changedAt: one.modifiedAt,
        from: place === null ? null : writtenBy(place),
        isInVariant: true,
      };
    }),
  ];
}

function documentTable(
  documents: readonly (ListedDocument & Partial<DocumentRow>)[],
): string {
  return table(documents, {
    none: "No document.",
    columns: [
      { head: "document", cell: ({ path }) => path.split("/").at(-1) ?? path },
      { head: "title", cell: ({ title }) => title },
      ...(documents.some(({ from = null }) => from !== null)
        ? [
            {
              head: "from",
              cell: ({ from }: Partial<DocumentRow>) => from ?? null,
            },
          ]
        : []),
      { head: "kind", cell: ({ kind }) => kind },
      ...(documents.some(({ changedAt }) => changedAt !== null)
        ? [
            {
              head: "changed",
              cell: ({ changedAt }: ListedDocument) => changedAt,
            },
          ]
        : []),
      ...(documents.some(({ isInVariant }) => isInVariant === true)
        ? [
            {
              head: "file",
              cell: ({
                isInVariant,
                path,
              }: ListedDocument & Partial<DocumentRow>) =>
                isInVariant === true ? path : null,
            },
          ]
        : []),
    ],
  });
}

export class DocumentListRunner implements CommandRunner<"document list"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"document list">): Promise<CommandPlan> {
    const { host, signal } = at;
    const { id: taskId, memberTask } = await new CommentNames(at).task(
      shared.task,
    );
    if (!memberTask && (await isArchived(host, taskId))) {
      const { documents } = await archivedDocuments(host, taskId);
      return {
        kind: "show",
        output: {
          data: { documents, variantDocuments: [] },
          text: documentTable(
            documents.map((one) => ({ ...one, changedAt: null })),
          ),
        },
      };
    }
    const read = async (): Promise<CommandOutput> => {
      if (memberTask) {
        const documents = (await host.team.task({ taskId }))?.documents ?? [];
        return {
          data: { documents },
          text: documentTable(
            documents.map((one) => ({ ...one, changedAt: one.updatedAt })),
          ),
        };
      }
      const list = await host.document.list({ taskId });
      const { documents, variantDocuments } = list;
      const rows = rowsOf(list);
      return {
        data: { documents, variantDocuments },
        text: [
          documentTable(rows),
          ...(rows.some(({ isInVariant }) => isInVariant)
            ? ["Read one that a variant holds: verdikt file read <file>"]
            : []),
        ].join("\n\n"),
      };
    };
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    const options = { signal };
    const change = memberTask
      ? await host.team.watchTask({ taskId, after: 0 }, options)
      : await host.document.watchList({ taskId, after: 0 }, options);
    return {
      kind: "watch",
      pieces: afterEachChange({ changes: [change], read }),
    };
  }
}
