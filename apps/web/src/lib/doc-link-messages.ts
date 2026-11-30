export type DocLinkCode =
  | "DOC_LINK.SOLO"
  | "DOC_LINK.PAUSED"
  | "DOC_LINK.UNREADABLE"
  | "DOC_LINK.NOT_FOUND"
  | "DOC_LINK.COPIED"
  | "DOC_LINK.NOT_COPIED"
  | "DOC_LINK.COPY_PAUSED_APP"
  | "DOC_LINK.COPY_PAUSED_SERVER"
  | "DOC_PATH.COPIED"
  | "DOC_PATH.NOT_COPIED"
  | "DOC_CONTENTS.COPIED"
  | "DOC_CONTENTS.NOT_COPIED";

export const DOC_LINK_MESSAGES = {
  "DOC_LINK.SOLO": {
    text: "Verdikt is in solo mode",
    detail: "Connect to an organization to open links",
    action: "Open Settings",
  },
  "DOC_LINK.PAUSED": {
    text: "Links are paused until the versions match",
    detail: "See the banner: sharing needs the server",
  },
  "DOC_LINK.UNREADABLE": {
    text: "Could not read this link",
    detail: "Verdikt could not look for its document. Paste it again to retry.",
  },
  "DOC_LINK.NOT_FOUND": {
    text: "No document at this link",
    detail: "It may have been deleted, or its task archived",
  },
  "DOC_LINK.COPIED": { text: "Link copied", detail: "{link}" },
  "DOC_LINK.NOT_COPIED": { text: "Could not copy the link" },
  "DOC_LINK.COPY_PAUSED_APP": {
    text: "Paused: update Verdikt to {neededVersion} or later. See the banner.",
  },
  "DOC_LINK.COPY_PAUSED_SERVER": {
    text: "Paused: {organisation}'s server needs {neededVersion} or later. See the banner.",
  },
  "DOC_PATH.COPIED": { text: "Path copied", detail: "{path}" },
  "DOC_PATH.NOT_COPIED": { text: "Could not copy the path" },
  "DOC_CONTENTS.COPIED": { text: "Contents copied", detail: "{name}" },
  "DOC_CONTENTS.NOT_COPIED": { text: "Could not copy the contents" },
} as const satisfies Record<
  DocLinkCode,
  { text: string; detail?: string; action?: string }
>;
