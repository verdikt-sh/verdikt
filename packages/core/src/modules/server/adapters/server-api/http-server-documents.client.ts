import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import {
  PUT_DOCUMENT_REFUSALS,
  READ_DOCUMENT_REFUSALS,
} from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type {
  DocumentContent,
  PutDocumentRefusal,
  ReadDocumentRefusal,
  ServerAnswer,
  ServerDocument,
  ServerDocumentsPort,
  SessionKey,
  UploadCall,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  HttpOutcome,
  ServerHttpClient,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import {
  DOCUMENT_KINDS,
  isTextDocumentKind,
} from "@repo/server-contract/document-path";
import {
  DOCUMENT_BYTES_CONTENT_TYPE,
  DOCUMENT_CONTENT_TYPE,
} from "@repo/server-contract/documents.contract";
import { z } from "zod";

const doneSchema = z
  .object({})
  .loose()
  .transform(() => null);

export class HttpServerDocumentsClient implements ServerDocumentsPort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async put(
    key: SessionKey,
    { signal, sentTogether, ...upload }: UploadCall,
  ): Promise<ServerAnswer<null, PutDocumentRefusal>> {
    const body = new File([Buffer.from(upload.bytes)], "document", {
      type: isTextDocumentKind(upload.kind)
        ? DOCUMENT_CONTENT_TYPE
        : DOCUMENT_BYTES_CONTENT_TYPE,
    });
    const outcome = await this.http.call(
      {
        key,
        send: (client, options) =>
          client.documents.upload(
            { query: { hash: upload.hash, kind: upload.kind }, body },
            options,
          ),
        schemaOf: () => doneSchema,
      },
      { signal, sentBytes: sentTogether ?? upload.bytes.byteLength },
    );
    return answerOf(
      {
        procedure: "documents.upload",
        outcome,
        refusals: PUT_DOCUMENT_REFUSALS,
        toValue: () => null,
      },
      this.logger,
    );
  }

  public async list(
    key: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<ServerDocument[]>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.documents.list({ taskId }, options),
      schemaOf: (loaded) => loaded.documents.taskDocumentsSchema,
    });
    return answerOf(
      {
        procedure: "documents.list",
        outcome,
        refusals: [],
        toValue: ({ documents }) => documents,
      },
      this.logger,
    );
  }

  public async read(
    key: SessionKey,
    id: string,
  ): Promise<ServerAnswer<DocumentContent, ReadDocumentRefusal>> {
    return answerOf(
      {
        procedure: "documents.read",
        outcome: await this.contentOf(key, id),
        refusals: READ_DOCUMENT_REFUSALS,
        toValue: (content) => content,
      },
      this.logger,
    );
  }

  private async contentOf(
    key: SessionKey,
    id: string,
  ): Promise<HttpOutcome<DocumentContent>> {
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
