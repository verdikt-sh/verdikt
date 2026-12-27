export type SessionAdditionKind =
  | "flow-step"
  | "flow-change"
  | "flow-new"
  | "tool-change"
  | "tool-new";

export type SessionAdditionPlace = "system-prompt" | "first-message";

export interface SessionAdditionPart {
  place: SessionAdditionPlace;
  text: string;
}

export interface SessionAddition {
  kind: SessionAdditionKind;
  parts: SessionAdditionPart[];
}

export interface GetSessionAdditionsResponseDto {
  additions: SessionAddition[];
}
