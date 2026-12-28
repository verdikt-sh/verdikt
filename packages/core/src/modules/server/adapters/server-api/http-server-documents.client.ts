import type { SendOptions } from "@repo/core/modules/server/adapters/server-api/call-limits.mapper";
import type {
  HttpOutcome,
  HttpSessionKey,
  ServerHttpClient,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import {
  DOCUMENT_KINDS,
  type DocumentKind,
  isTextDocumentKind,
} from "@repo/server-contract/document-path";
import {
  DOCUMENT_BYTES_CONTENT_TYPE,
  DOCUMENT_CONTENT_TYPE,
  type TaskDocuments,
} from "@repo/server-contract/documents.contract";
import { z } from "zod";

export interface HttpDocumentUpload {
  hash: string;
  kind: DocumentKind;
  bytes: Uint8Array;
}

export interface HttpDocumentContent {
  kind: DocumentKind;
  bytes: Uint8Array;
}

const doneSchema = z
  .object({})
  .loose()
  .transform(() => null);

export class HttpServerDocumentsClient {
  public constructor(private readonly http: ServerHttpClient) {}

  public put(
    key: HttpSessionKey,
    { signal, sentBytes, ...upload }: HttpDocumentUpload & SendOptions,
  ): Promise<HttpOutcome<null>> {
    const body = new File([Buffer.from(upload.bytes)], "document", {
      type: isTextDocumentKind(upload.kind)
        ? DOCUMENT_CONTENT_TYPE
        : DOCUMENT_BYTES_CONTENT_TYPE,
    });
    return this.http.call(
      {
        key,
        send: (client, options) =>
          client.documents.upload(
            { query: { hash: upload.hash, kind: upload.kind }, body },
            options,
          ),
        schemaOf: () => doneSchema,
      },
      { signal, sentBytes: sentBytes ?? upload.bytes.byteLength },
    );
  }

  public list(
    key: HttpSessionKey,
    taskId: string,
  ): Promise<HttpOutcome<TaskDocuments>> {
    return this.http.call({
      key,
      send: (client, options) => client.documents.list({ taskId }, options),
      schemaOf: (loaded) => loaded.documents.taskDocumentsSchema,
    });
  }

  public async read(
    key: HttpSessionKey,
    id: string,
  ): Promise<HttpOutcome<HttpDocumentContent>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.documents.read({ id, kinds: [...DOCUMENT_KINDS] }, options),
      schemaOf: (loaded) => loaded.documents.documentContentSchema,
    });
    if (outcome.kind !== "answered") {
      return outcome;
    }
    const { headers, body } = outcome.value;
    return {
      kind: "answered",
      value: {
        kind: headers["x-verdikt-document-type"],
        bytes: new Uint8Array(await body.arrayBuffer()),
      },
    };
  }
}
