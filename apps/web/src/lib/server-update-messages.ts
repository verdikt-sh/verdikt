import type { Message } from "~/lib/page-messages";

export type ServerUpdateCode =
  | "SERVER_UPDATE.OFFERED"
  | "SERVER_UPDATE.WAY_UNREAD"
  | "SERVER_UPDATE.UPDATING"
  | "SERVER_UPDATE.MIGRATING"
  | "SERVER_UPDATE.DONE"
  | "SERVER_UPDATE.IMAGE_MISSING"
  | "SERVER_UPDATE.NOT_READY"
  | "SERVER_UPDATE.REVISION_NOT_READY"
  | "SERVER_UPDATE.STOPPED"
  | "SERVER_UPDATE.FAILED"
  | "SERVER_UPDATE.LATE"
  | "SERVER_UPDATE.COMMAND_NOT_COPIED"
  | "RELEASE.BREAKS"
  | "RELEASE.NOTES_UNREAD";

export const SERVER_UPDATE_EXCEPTION_MESSAGES = {
  "SERVER_UPDATE.NOT_OFFERED": {
    text: "{organisation}'s server cannot update itself",
    detail: "Update it by hand: the guide says how.",
  },
  "SERVER_UPDATE.VERSION_REFUSED": {
    text: "{organisation}'s server refused this version",
    detail: "It only takes a stable release newer than the one it runs.",
  },
  "SERVER_UPDATE.RUNNING": {
    text: "{organisation}'s server is already updating",
    detail: "Someone else started it. Wait for it to end.",
  },
  "SERVER_UPDATE.NOT_ALLOWED": {
    text: "{organisation}'s server may not update itself",
    detail:
      "Google Cloud refused. Run the deploy script again with SELF_UPDATE=on.",
  },
  "SERVER_UPDATE.PINNED": {
    text: "{organisation}'s server is held on one revision",
    detail: "Its traffic was rolled back. The guide says how to let it go.",
  },
  "SERVER_UPDATE.OTHER_IMAGE": {
    text: "{organisation}'s server does not run the published image",
    detail: "Verdikt only updates that one. Update this server by hand.",
  },
  "SERVER_UPDATE.RELEASE_UNREAD": {
    text: "{organisation}'s server could not check this version",
    detail:
      "It asks GitHub whether the release is still published. Try again in a moment.",
  },
  "SERVER_UPDATE.HOST_UNREACHABLE": {
    text: "{organisation}'s server could not start its update",
    detail:
      "What updates it did not answer. Check that it runs, then try again.",
  },
} as const;

export const SERVER_UPDATE_MESSAGES = {
  "SERVER_UPDATE.OFFERED": {
    text: "{organisation}'s server can be updated",
    detail: "From {from} to {to}",
    action: "Update server",
  },
  "SERVER_UPDATE.WAY_UNREAD": {
    text: "{organisation}'s server did not say how it updates",
    action: "Check again",
  },
  "SERVER_UPDATE.UPDATING": {
    text: "Updating {organisation}'s server",
    detail: "From {from} to {to}. You can keep working.",
  },
  "SERVER_UPDATE.MIGRATING": {
    text: "Updating {organisation}'s server",
    detail: "{to} is migrating its database. You can keep working.",
  },
  "SERVER_UPDATE.DONE": { text: "{organisation}'s server now runs {to}" },
  "SERVER_UPDATE.IMAGE_MISSING": {
    text: "{organisation}'s server was not updated",
    detail: "{to} could not be downloaded. It still runs {from}.",
  },
  "SERVER_UPDATE.NOT_READY": {
    text: "{organisation}'s server was not updated",
    detail: "{to} did not start, so {from} was put back.",
  },
  "SERVER_UPDATE.REVISION_NOT_READY": {
    text: "{organisation}'s server was not updated",
    detail: "{to} did not get ready. Google Cloud keeps {from} running.",
  },
  "SERVER_UPDATE.STOPPED": {
    text: "{organisation}'s server may be down",
    detail:
      "{to} did not start, and {from} did not come back. Look at its logs, and restore the backup.",
  },
  "SERVER_UPDATE.FAILED": {
    text: "{organisation}'s server was not updated",
    detail: "The update to {to} stopped before its end. Look at its logs.",
  },
  "SERVER_UPDATE.LATE": {
    text: "{organisation}'s server takes too long",
    detail: "It does not run {to} yet. Look at its logs.",
  },
  "SERVER_UPDATE.COMMAND_NOT_COPIED": {
    text: "Couldn't copy the command",
    detail: "Select it, then copy it.",
  },
  "RELEASE.BREAKS": { text: "It has breaking changes." },
  "RELEASE.NOTES_UNREAD": {
    text: "Not every release in between could be read. Read the release notes first.",
  },
} as const satisfies Record<ServerUpdateCode, Message>;
