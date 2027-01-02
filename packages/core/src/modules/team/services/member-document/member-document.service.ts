import { Inject, Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { InFlight } from "@repo/core/libs/async/in-flight";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type DocumentReading,
  DocumentService,
} from "@repo/core/modules/document/document.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  MEMBER_DOCUMENT_COPIES,
  type MemberDocumentCopiesPort,
  type MemberDocumentCopyPlace,
} from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import {
  MEMBER_TASK_REPOSITORY,
  type MemberTaskRepositoryPort,
} from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import type {
  MemberDocumentFacts,
  MemberTaskDetail,
} from "@repo/core/modules/team/domain/board/board.types";
import { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import {
  MemberDocumentMismatchException,
  MemberDocumentUnavailableException,
} from "@repo/core/modules/team/domain/member-document/member-document.exceptions";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";
import {
  MEMBER_DOCUMENT_SOURCE,
  type MemberDocumentSourcePort,
} from "@repo/core/modules/team/services/member-document/member-document-source.port";
import type {
  CopyHome,
  CopyWriting,
  LoadOutcome,
  MemberDocumentInput,
  MemberDocumentKeepOutcome,
  MemberDocumentKeeping,
  MemberDocumentLoadOptions,
  MemberDocumentsLoaded,
  ObtainedBytes,
} from "@repo/core/modules/team/services/member-document/member-document.types";
import { documentContentHash } from "@repo/server-contract/document-content";
import { isTextDocumentKind } from "@repo/server-contract/document-path";

const LOADS_AT_ONCE = 4;

const READINGS_KEPT = 4096;

const NO_BYTES = new Uint8Array();

function readingKeyOf({ path, contentHash }: MemberDocumentFacts): string {
  return `${contentHash}\u0000${path}`;
}

function placeKeyOf({ orgId, taskId, file }: MemberDocumentCopyPlace): string {
  return `${orgId}/${taskId}/${file}`;
}

@Injectable()
export class MemberDocumentService {
  readonly #fetching = new Map<string, Promise<Uint8Array | null>>();
  readonly #obtaining = new Map<string, Promise<ObtainedBytes | null>>();
  readonly #readings = new Map<string, DocumentReading | null>();
  readonly #writes = new KeyedQueue();
  readonly #demands = new InFlight();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly board: BoardService,
    @Inject(MEMBER_DOCUMENT_COPIES)
    private readonly copies: MemberDocumentCopiesPort,
    @Inject(MEMBER_DOCUMENT_COPY_REPOSITORY)
    private readonly copyRows: MemberDocumentCopyRepositoryPort,
    @Inject(MEMBER_TASK_REPOSITORY)
    private readonly memberTasks: MemberTaskRepositoryPort,
    @Inject(MEMBER_DOCUMENT_SOURCE)
    private readonly source: MemberDocumentSourcePort,
    private readonly documents: DocumentService,
    private readonly files: LockedCopiesFilesService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
  }

  public obtain(document: MemberDocumentFacts): Promise<Uint8Array | null> {
    return this.#demands.track(() => this.obtainNow(document));
  }

  public pathOf(input: MemberDocumentInput): Promise<string | null> {
    return this.#demands.track(() => this.pathNow(input));
  }

  public bytesOfDocument(
    document: MemberDocumentFacts,
  ): Promise<Uint8Array | null> {
    return this.#demands.track(() => this.bytesNow(document));
  }

  public load(
    documents: readonly MemberDocumentFacts[],
    options: MemberDocumentLoadOptions = {},
  ): Promise<MemberDocumentsLoaded> {
    return this.#demands.track(() => this.loadNow(documents, options));
  }

  public settled(): Promise<void> {
    return this.#demands.settled();
  }

  public async keep({
    orgId,
    taskId,
    document,
  }: MemberDocumentKeeping): Promise<MemberDocumentKeepOutcome> {
    const place = { orgId, taskId, file: this.files.copyOf(document.path) };
    const { path, contentHash } = document;
    const rows = await this.copyRows.findByTask(taskId);
    if (
      rows.some((row) => row.path === path && row.contentHash === contentHash)
    ) {
      return "kept";
    }
    const home = { place, path, contentHash, keeps: true, copied: null };
    try {
      return (await this.obtained(document, home))?.copy ?? "skipped";
    } catch (error) {
      if (error instanceof MemberDocumentMismatchException) {
        return "skipped";
      }
      throw error;
    }
  }

  public async withReadings(
    detail: MemberTaskDetail,
  ): Promise<MemberTaskDetail> {
    const unknown = detail.documents.filter(
      (document) =>
        isTextDocumentKind(document.kind) &&
        !this.#readings.has(readingKeyOf(document)),
    );
    const homes = await this.homesOf(unknown);
    const documents = await Promise.all(
      detail.documents.map(async (document) => {
        const reading = await this.readingOf(
          document,
          homes.get(document.id) ?? null,
        );
        return reading === null
          ? document
          : { ...document, title: reading.title, excerpt: reading.excerpt };
      }),
    );
    return { ...detail, documents };
  }

  private async obtainNow(
    document: MemberDocumentFacts,
  ): Promise<Uint8Array | null> {
    const home = await this.homeOf(document);
    return (await this.bytesOf(document, home))?.bytes ?? null;
  }

  private async pathNow({
    taskId,
    path,
  }: MemberDocumentInput): Promise<string | null> {
    const document = await this.documentOf({ taskId, path });
    if (document === null) {
      return null;
    }
    const home = await this.homeOf(document);
    if (home?.keeps !== true) {
      return null;
    }
    try {
      const obtained = await this.bytesOf(document, home);
      return obtained?.copy === "kept"
        ? await this.copies.pathOf(home.place)
        : null;
    } catch (error) {
      if (
        error instanceof MemberDocumentUnavailableException ||
        error instanceof MemberDocumentMismatchException
      ) {
        return null;
      }
      throw error;
    }
  }

  private async bytesNow(
    document: MemberDocumentFacts,
  ): Promise<Uint8Array | null> {
    try {
      return await this.obtainNow(document);
    } catch (error) {
      this.logger.warn("a member document could not be copied", {
        err: error,
        documentId: document.id,
      });
      return null;
    }
  }

  private async loadNow(
    documents: readonly MemberDocumentFacts[],
    { signal }: MemberDocumentLoadOptions,
  ): Promise<MemberDocumentsLoaded> {
    const homes = await this.homesOf(documents);
    const outcomes = await inBatches(documents, {
      size: LOADS_AT_ONCE,
      signal,
      map: async (document) => ({
        hash: document.contentHash,
        loading: await this.loadOne(document, homes.get(document.id) ?? null),
      }),
    });
    return {
      loaded: outcomes.filter(({ loading }) => loading === "loaded").length,
      failed: outcomes
        .filter(({ loading }) => loading === "failed")
        .map(({ hash }) => hash),
    };
  }

  private async documentOf({
    taskId,
    path,
  }: MemberDocumentInput): Promise<MemberDocumentFacts | null> {
    const detail = await this.board.task(taskId);
    return (
      detail?.documents.find((candidate) => candidate.path === path) ?? null
    );
  }

  private async homeOf(
    document: MemberDocumentFacts,
  ): Promise<CopyHome | null> {
    return (await this.homesOf([document])).get(document.id) ?? null;
  }

  private async homesOf(
    documents: readonly MemberDocumentFacts[],
  ): Promise<Map<string, CopyHome>> {
    const homes = new Map<string, CopyHome>();
    if (documents.length === 0) {
      return homes;
    }
    const wanted = new Set(documents.map(({ id }) => id));
    const tasks = await this.memberTasks.findByDocumentIds([...wanted]);
    for (const task of tasks) {
      const rows = await this.copyRows.findByTask(task.id);
      const copied = new Map(rows.map((row) => [row.path, row.contentHash]));
      for (const document of task.documents) {
        if (!wanted.has(document.id)) {
          continue;
        }
        homes.set(document.id, {
          place: {
            orgId: task.orgId,
            taskId: task.id,
            file: this.files.copyOf(document.path),
          },
          path: document.path,
          contentHash: document.contentHash,
          keeps: task.archivedAt === null,
          copied: copied.get(document.path) ?? null,
        });
      }
    }
    return homes;
  }

  private async loadOne(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<LoadOutcome> {
    if (!isTextDocumentKind(document.kind)) {
      return "held";
    }
    const held =
      home?.keeps === true
        ? home.copied === document.contentHash
        : this.#readings.has(readingKeyOf(document));
    if (held) {
      return "held";
    }
    try {
      const obtained = await this.obtained(document, home);
      if (
        obtained === null ||
        (home?.keeps === true && obtained.copy !== "kept")
      ) {
        return "failed";
      }
      this.remember(document, obtained.bytes);
      return "loaded";
    } catch (error) {
      this.logger.warn("a member document could not be loaded", {
        err: error,
        documentId: document.id,
      });
      return "failed";
    }
  }

  private async readingOf(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<DocumentReading | null> {
    if (!isTextDocumentKind(document.kind)) {
      return this.documents.readingOf({ path: document.path, bytes: NO_BYTES });
    }
    const known = this.#readings.get(readingKeyOf(document));
    if (known !== undefined) {
      return known;
    }
    const bytes = home === null ? null : await this.copied(document, home);
    return bytes === null ? null : this.remember(document, bytes);
  }

  private remember(
    document: MemberDocumentFacts,
    bytes: Uint8Array,
  ): DocumentReading | null {
    const reading = this.documents.readingOf({ path: document.path, bytes });
    this.#readings.set(readingKeyOf(document), reading);
    for (const [oldest] of this.#readings) {
      if (this.#readings.size <= READINGS_KEPT) {
        break;
      }
      this.#readings.delete(oldest);
    }
    return reading;
  }

  private async bytesOf(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<ObtainedBytes | null> {
    const copied = home === null ? null : await this.copied(document, home);
    return copied === null
      ? this.obtained(document, home)
      : { bytes: copied, copy: "kept" };
  }

  private async copied(
    document: MemberDocumentFacts,
    home: CopyHome,
  ): Promise<Uint8Array | null> {
    if (home.copied !== document.contentHash) {
      return null;
    }
    const bytes = await this.copies.read(home.place).catch((error: unknown) => {
      this.logger.warn("a member document copy could not be read", {
        err: error,
        documentId: document.id,
      });
      return null;
    });
    if (bytes === null) {
      return null;
    }
    if ((await documentContentHash(bytes)) === document.contentHash) {
      return bytes;
    }
    this.logger.warn("a member document copy no longer matched its hash", {
      documentId: document.id,
    });
    return null;
  }

  private obtained(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<ObtainedBytes | null> {
    const key = `${home === null ? document.id : placeKeyOf(home.place)}\u0000${document.contentHash}`;
    const running = this.#obtaining.get(key);
    if (running !== undefined) {
      return running;
    }
    const obtaining = this.fetchAndKeep(document, home).finally(() => {
      this.#obtaining.delete(key);
    });
    this.#obtaining.set(key, obtaining);
    return obtaining;
  }

  private async fetchAndKeep(
    document: MemberDocumentFacts,
    home: CopyHome | null,
  ): Promise<ObtainedBytes | null> {
    const bytes = await this.fetched(document, home?.place.orgId ?? null);
    if (bytes === null) {
      return null;
    }
    const copy =
      home?.keeps === true
        ? await this.#writes.run(placeKeyOf(home.place), () =>
            this.keepNow({ document, home, bytes }),
          )
        : "skipped";
    return { bytes, copy };
  }

  private async keepNow({
    document,
    home,
    bytes,
  }: CopyWriting): Promise<MemberDocumentKeepOutcome> {
    try {
      if (!(await this.isCurrent(document, home))) {
        return "skipped";
      }
      await this.copies.write(home.place, bytes);
      const copy = MemberDocumentCopyAggregate.keep({
        orgId: home.place.orgId,
        taskId: home.place.taskId,
        path: home.path,
        contentHash: document.contentHash,
        at: this.clock.now(),
      });
      await this.copyRows.save(copy);
      if (await this.isCurrent(document, home)) {
        return "kept";
      }
      await this.copies.remove(home.place);
      await this.copyRows.delete(copy);
      return "skipped";
    } catch (error) {
      this.logger.warn("a member document could not be copied to this device", {
        err: error,
        documentId: document.id,
      });
      return error instanceof ArgumentInvalidException
        ? "skipped"
        : "write-failed";
    }
  }

  private async isCurrent(
    document: MemberDocumentFacts,
    home: CopyHome,
  ): Promise<boolean> {
    const current = await this.homeOf(document);
    return (
      current?.keeps === true &&
      current.path === home.path &&
      current.contentHash === document.contentHash
    );
  }

  private fetched(
    document: MemberDocumentFacts,
    orgId: string | null,
  ): Promise<Uint8Array | null> {
    const key = `${orgId ?? ""}\u0000${document.contentHash}`;
    const running = this.#fetching.get(key);
    if (running !== undefined) {
      return running;
    }
    const fetching = this.fetchChecked(document, orgId).finally(() => {
      this.#fetching.delete(key);
    });
    this.#fetching.set(key, fetching);
    return fetching;
  }

  private async fetchChecked(
    document: MemberDocumentFacts,
    orgId: string | null,
  ): Promise<Uint8Array | null> {
    const fetched = await this.source.fetch(document, orgId);
    if (fetched === null) {
      return null;
    }
    if ((await documentContentHash(fetched)) !== document.contentHash) {
      this.logger.warn("a member document did not match its content hash", {
        documentId: document.id,
      });
      throw new MemberDocumentMismatchException(
        "The member document did not match its content hash",
      );
    }
    return fetched;
  }
}
