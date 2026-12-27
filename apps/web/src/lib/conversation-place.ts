import type {
  ServerConversations,
  ServerConversationState,
} from "@repo/sdk/archive";

export type ConversationLoss =
  | Exclude<ServerConversationState, "available" | "not-shared">
  | "not-here"
  | "unchecked";

export type ConversationPlace =
  | "asking"
  | "here"
  | "on-server"
  | ConversationLoss;

type AwayPlace = Exclude<ConversationPlace, "here">;

type ServerAnswer = {
  data: ServerConversations | undefined;
  isError: boolean;
};

function placeOf(state: ServerConversationState | undefined): AwayPlace {
  switch (state) {
    case undefined:
    case "not-shared":
      return "not-here";
    case "available":
      return "on-server";
    case "app-outdated":
    case "not-kept":
    case "pruned":
    case "server-away":
    case "server-outdated":
    case "signed-out":
    case "too-large":
      return state;
  }
}

export function placeOnServer(
  { data, isError }: ServerAnswer,
  sessionId: string,
): AwayPlace {
  if (data === undefined) return isError ? "unchecked" : "asking";
  return placeOf(
    data.conversations.find((found) => found.sessionId === sessionId)?.state,
  );
}

export function opensAt(place: ConversationPlace): boolean {
  return place === "here" || place === "on-server";
}

export function lossOf(place: ConversationPlace): ConversationLoss | null {
  return place === "here" || place === "on-server" || place === "asking"
    ? null
    : place;
}

export function asksAgain(place: ConversationPlace): boolean {
  return place === "server-away" || place === "unchecked";
}
