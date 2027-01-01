import type { Message } from "~/lib/page-messages";

export type MemberDocumentCode =
  | "MEMBER_DOCUMENTS.AWAY"
  | "MEMBER_DOCUMENTS.CARD_UNREACHABLE"
  | "MEMBER_DOCUMENTS.DOWNLOADING"
  | "MEMBER_DOCUMENTS.HERE_FOR"
  | "MEMBER_DOCUMENTS.HERE_TODAY"
  | "MEMBER_DOCUMENTS.HERE_TOMORROW"
  | "MEMBER_DOCUMENTS.KEPT"
  | "MEMBER_DOCUMENTS.ON_SERVER"
  | "MEMBER_DOCUMENTS.PINNED"
  | "MEMBER_DOCUMENTS.UNREACHABLE";

export const MEMBER_DOCUMENT_MESSAGES = {
  "MEMBER_DOCUMENTS.AWAY": { text: "Not on {device} yet" },
  "MEMBER_DOCUMENTS.CARD_UNREACHABLE": {
    text: "Not on {device}, and the server cannot be reached",
  },
  "MEMBER_DOCUMENTS.DOWNLOADING": { text: "Downloading" },
  "MEMBER_DOCUMENTS.HERE_FOR": { text: "Here for {days}" },
  "MEMBER_DOCUMENTS.HERE_TODAY": { text: "Here until later today" },
  "MEMBER_DOCUMENTS.HERE_TOMORROW": { text: "Here until tomorrow" },
  "MEMBER_DOCUMENTS.KEPT": { text: "Kept on {device}" },
  "MEMBER_DOCUMENTS.ON_SERVER": { text: "On the server" },
  "MEMBER_DOCUMENTS.PINNED": { text: "Always kept on {device}" },
  "MEMBER_DOCUMENTS.UNREACHABLE": {
    text: "Can't reach {organisation}.",
    detail: "What is not on {device} opens once the server answers.",
  },
} as const satisfies Record<MemberDocumentCode, Message>;
