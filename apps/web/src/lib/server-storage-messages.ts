export type ServerStorageCode =
  | "SERVER_STORAGE.NOW_REQUIRED"
  | "SERVER_STORAGE.NOW_REFUSED"
  | "SERVER_STORAGE.NOT_LOADED"
  | "SERVER_STORAGE.RULES_TOO_OLD"
  | "SERVER_STORAGE.KEPT_NOT_TOLD"
  | "SERVER_STORAGE.KEPT_TOO_OLD"
  | "SERVER_STORAGE.LIMIT_TOO_OLD"
  | "SERVER_STORAGE.PAUSED"
  | "SERVER_STORAGE.FULL"
  | "SERVER_STORAGE.DELETIONS_HELD"
  | "SERVER_STORAGE.COVERAGE_TOO_OLD"
  | "SERVER_STORAGE.BREAKDOWN_TOO_OLD";

export const SERVER_STORAGE_MESSAGES = {
  "SERVER_STORAGE.NOW_REQUIRED": {
    text: "{name}: required from now on. Members are told.",
  },
  "SERVER_STORAGE.NOW_REFUSED": {
    text: "Apps stop sending. What the server has stays until a rule removes it.",
  },
  "SERVER_STORAGE.NOT_LOADED": {
    text: "This could not be loaded.",
    action: "Retry",
  },
  "SERVER_STORAGE.RULES_TOO_OLD": {
    text: "This server is too old to set what members send. Until it is updated, apps follow the rules above. Personal tasks are never sent.",
  },
  "SERVER_STORAGE.KEPT_NOT_TOLD": {
    text: "This server is too old to tell members what it keeps. Ask an owner or an admin.",
  },
  "SERVER_STORAGE.KEPT_TOO_OLD": {
    text: "This server is too old to stop receiving, to keep by archive date or to wait before it deletes: a change that deletes applies at once.",
  },
  "SERVER_STORAGE.LIMIT_TOO_OLD": {
    text: "This server is too old for one limit on all kinds. You can still limit each kind above.",
  },
  "SERVER_STORAGE.FULL": {
    text: "The server is full: apps hold what is new.",
  },
  "SERVER_STORAGE.DELETIONS_HELD": {
    text: "Nothing is deleted until {day}: this server was restored.",
  },
  "SERVER_STORAGE.COVERAGE_TOO_OLD": {
    text: "This server is too old to say who sends what.",
  },
  "SERVER_STORAGE.BREAKDOWN_TOO_OLD": {
    text: "This server is too old to say where it comes from.",
  },
  "SERVER_STORAGE.PAUSED": { text: "Server storage is paused" },
} as const;
