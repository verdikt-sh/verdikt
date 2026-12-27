import type { Message } from "~/lib/page-messages";

export type SecretCode =
  | "SECRET.NAME"
  | "SECRET.SHORT"
  | "SECRET.ASKED"
  | "SECRET.TOO_SHORT"
  | "SECRET.KEPT"
  | "SECRET.OPENED"
  | "SECRET.FLOWS"
  | "SECRET.NOT_SAVED"
  | "SECRET.NOT_DELETED"
  | "SECRET.NO_PLACE"
  | "SECRET.NO_KEYRING"
  | "SECRET.FILE_OFFERED"
  | "SECRET.FILE_INSTEAD"
  | "SECRET.UNREADABLE"
  | "SECRET.UNREADABLE_LOST"
  | "SECRET.UNREADABLE_NOT_SAVED"
  | "SECRET.NOT_LOADED";

export const SECRET_MESSAGES = {
  "SECRET.NAME": {
    text: "A name holds capital letters, digits and _, and does not start with a digit.",
  },
  "SECRET.SHORT": {
    text: "Use at least {shortest} characters: Verdikt could not hide a shorter value in logs.",
  },
  "SECRET.ASKED": {
    text: "Paste it once: next runs find it. Change it any time in Settings › Secrets.",
  },
  "SECRET.TOO_SHORT": {
    text: "A secret holds at least {shortest} characters, so it can be masked.",
  },
  "SECRET.KEPT": {
    text: "Kept on {device} only, never shown again. Agents never get it.",
  },
  "SECRET.OPENED": {
    text: "Kept for other flows or tools only: saving it here opens it to all of them.",
  },
  "SECRET.FLOWS": {
    text: "That flow or tool is not one of yours anymore: pick another.",
  },
  "SECRET.NOT_SAVED": { text: "Verdikt could not save it on {device}." },
  "SECRET.NOT_DELETED": {
    text: "{name} was not deleted",
    detail: "Verdikt still keeps it on {device}. Try again in a moment.",
  },
  "SECRET.NO_PLACE": {
    text: "Verdikt has nowhere to keep a secret on {device}.",
  },
  "SECRET.NO_KEYRING": {
    text: "No keyring on {device}",
    detail:
      "Verdikt keeps no secret here. Your flows can still read the ones your shell sets.",
  },
  "SECRET.FILE_OFFERED": {
    text: "No keyring on {device}",
    detail:
      "Secrets go to {file}, in plain text, readable by you only (0600). Anyone who can log in as you, or reads a backup of that folder, can read them. A secret input typed when a flow starts is kept the same way in flow-run-inputs.json, next to it, as long as its run exists.",
  },
  "SECRET.FILE_INSTEAD": {
    text: "Is {keyring} gone for good?",
    detail:
      "Enter your secrets again in {file}, in plain text, readable by you only (0600). What {keyring} encrypted stays where it is. Conversations begun before then stay on this device: their old secrets can no longer be masked.",
  },
  "SECRET.UNREADABLE": {
    text: "Verdikt could not read the secrets it keeps",
    detail:
      "A flow or a tool that needs one says so and does not start. Unlock your keychain, or allow Verdikt when it asks, then read them again. Verdikt never writes over secrets it could not read. If it can read none of them once the keychain is unlocked, it lets you enter them again here.",
    action: "Read again",
  },
  "SECRET.UNREADABLE_LOST": {
    text: "Verdikt could not read the secrets it keeps",
    detail:
      "A flow or a tool that needs one says so and does not start. Unlock your keychain, or allow Verdikt when it asks, then read them again. If they stay unreadable, enter again the ones your flows and tools need: what could not be read is set aside, not deleted. Conversations begun before then stay on this device: their old secrets can no longer be masked.",
    action: "Read again",
  },
  "SECRET.UNREADABLE_NOT_SAVED": {
    text: "Verdikt could not read the secrets it keeps, so it saved nothing. Unlock {keyring}, then save again.",
  },
  "SECRET.NOT_LOADED": { text: "Your secrets could not be loaded." },
} as const satisfies Record<SecretCode, Message>;
