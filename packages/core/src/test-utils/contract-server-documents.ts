import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  refusedOr,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import {
  documentKindsRead,
  readsChange,
} from "@repo/server-contract/document-path";
import {
  DOCUMENT_CONTENT_TYPE,
  documentsContract,
} from "@repo/server-contract/documents.contract";

export function documentsRouterOf(
  api: ServerApiPort,
): Router<typeof documentsContract, StubContext> {
  const os = implement(documentsContract).$context<StubContext>();
  return {
    upload: os.upload.handler(async ({ context, input, errors }) => {
      const bytes = new Uint8Array(await input.body.arrayBuffer());
      refusedOr(
        await api.documents.put(keyOf(context), {
          hash: input.query.hash,
          kind: input.query.kind ?? "markdown",
          bytes,
        }),
        {
          "hash-mismatch": errors["DOCUMENTS.HASH_MISMATCH"],
          "not-text": errors["DOCUMENTS.NOT_TEXT"],
          "kind-not-kept": errors["DOCUMENTS.KIND_NOT_KEPT"],
          "too-large": errors["DOCUMENTS.TOO_LARGE"],
        },
      );
      return { stored: true };
    }),
    list: os.list.handler(async ({ context, input }) => ({
      documents: valueOf(
        await api.documents.list(keyOf(context), input.taskId),
      ),
    })),
    read: os.read.handler(async ({ context, input, errors }) => {
      const { kind, bytes } = refusedOr(
        await api.documents.read(keyOf(context), input.id),
        { "document-gone": errors["DOCUMENTS.NOT_FOUND"] },
      );
      if (!documentKindsRead(input.kinds).includes(kind)) {
        throw errors["DOCUMENTS.NOT_FOUND"]();
      }
      return {
        headers: {
          "x-content-type-options": "nosniff" as const,
          "cache-control": "no-store" as const,
          "x-verdikt-document-type": kind,
        },
        body: new File([Buffer.from(bytes)], "document.txt", {
          type: DOCUMENT_CONTENT_TYPE,
        }),
      };
    }),
  };
}

export function changesReadBy<
  Change extends { table: string; row: Record<string, unknown> },
>(named: readonly string[] | undefined, changes: readonly Change[]): Change[] {
  const kinds = documentKindsRead(named);
  return changes.filter((change) => readsChange(kinds, change));
}
