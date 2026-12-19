import { Injectable } from "@nestjs/common";

export const SUGGESTIONS_KEPT = 50;

export interface Suggestion {
  value: string;
  label: string;
  url: string | null;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function httpsOf(value: unknown): string | null {
  if (typeof value !== "string" || !URL.canParse(value)) {
    return null;
  }
  return new URL(value).protocol === "https:" ? value : null;
}

function suggestionOf(entry: unknown): Suggestion | null {
  if (typeof entry !== "object" || entry === null) {
    return null;
  }
  const field = (key: string): unknown =>
    Object.getOwnPropertyDescriptor(entry, key)?.value;
  const value = textOf(field("value"));
  if (value === null) {
    return null;
  }
  return {
    value,
    label: textOf(field("label")) ?? value,
    url: httpsOf(field("url")),
  };
}

@Injectable()
export class SuggestionListDomainService {
  public parsed(stdout: string): Suggestion[] | null {
    let read: unknown;
    try {
      read = JSON.parse(stdout);
    } catch {
      return null;
    }
    if (!Array.isArray(read)) {
      return null;
    }
    return read
      .map(suggestionOf)
      .filter((suggestion) => suggestion !== null)
      .slice(0, SUGGESTIONS_KEPT);
  }
}
