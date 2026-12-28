import type { RunnersOf } from "@repo/host/command/command-plan";
import { DocumentDeleteRunner } from "@repo/host/command/runners/document/document-delete.runner";
import { DocumentLinkRunner } from "@repo/host/command/runners/document/document-link.runner";
import { DocumentListRunner } from "@repo/host/command/runners/document/document-list.runner";
import { DocumentReadRunner } from "@repo/host/command/runners/document/document-read.runner";
import { DocumentSharingRunner } from "@repo/host/command/runners/document/document-sharing.runner";

export const documentRunners: RunnersOf<"document"> = {
  "document list": new DocumentListRunner(),
  "document read": new DocumentReadRunner(),
  "document delete": new DocumentDeleteRunner(),
  "document sharing": new DocumentSharingRunner(),
  "document link": new DocumentLinkRunner(),
};
