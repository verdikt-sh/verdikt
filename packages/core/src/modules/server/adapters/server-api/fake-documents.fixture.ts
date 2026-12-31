import type { FakeDocumentShelf } from "@repo/core/modules/server/adapters/server-api/fake-document-shelf.fixture";
import type { Unidentified } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  DocumentContent,
  PutDocumentRefusal,
  ReadDocumentRefusal,
  ServerAnswer,
  ServerDocument,
  ServerDocumentsPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { DocumentUpload } from "@repo/core/modules/server/domain/server/server-call.types";

export class FakeDocuments implements ServerDocumentsPort {
  public constructor(
    private readonly shelf: FakeDocumentShelf,
    private readonly member: (
      session: SessionKey,
    ) => Promise<Granted | Unidentified>,
  ) {}

  public async put(
    session: SessionKey,
    upload: DocumentUpload,
  ): Promise<ServerAnswer<null, PutDocumentRefusal>> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { organisationId: orgId, documents: settings } = granted.script;
    return this.shelf.put({ orgId, upload, settings });
  }

  public async list(
    session: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<ServerDocument[]>> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { organisationId } = granted.script;
    return { ok: true, value: this.shelf.list(organisationId, taskId) };
  }

  public async read(
    session: SessionKey,
    id: string,
  ): Promise<ServerAnswer<DocumentContent, ReadDocumentRefusal>> {
    const granted = await this.member(session);
    return "failure" in granted
      ? granted
      : this.shelf.read(granted.script.organisationId, id);
  }
}
