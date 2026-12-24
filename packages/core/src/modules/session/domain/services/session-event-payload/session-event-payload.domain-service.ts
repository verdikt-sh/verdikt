import { Injectable } from "@nestjs/common";
import type { JsonValue } from "@repo/core/modules/session/domain/session-event/session-event.types";

const STRING_CHARACTERS = 512;
const ARRAY_ITEMS = 20;
const DEPTH = 6;
const PAYLOAD_BYTES = 4096;
const MORE_KEYS = "…";

type JsonObject = { readonly [key: string]: JsonValue };

function sizeOf(value: JsonValue): number {
  return Buffer.byteLength(JSON.stringify(value));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

@Injectable()
export class SessionEventPayloadDomainService {
  public bytesOf(body: unknown): number {
    const text: unknown = JSON.stringify(body);
    return typeof text === "string" ? Buffer.byteLength(text) : 0;
  }

  public truncated(body: unknown): JsonValue {
    const cut = this.cut(body, 0);
    if (sizeOf(cut) <= PAYLOAD_BYTES) {
      return cut;
    }
    if (!isObject(cut)) {
      return "… (array)";
    }
    return this.fitted(this.flattened(cut));
  }

  private cut(value: unknown, depth: number): JsonValue {
    if (typeof value === "string") {
      return this.cutString(value);
    }
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }
    if (typeof value === "boolean" || value === null) {
      return value;
    }
    if (Array.isArray(value) || isObject(value)) {
      return depth >= DEPTH ? "… (deeper)" : this.cutNested(value, depth + 1);
    }
    return null;
  }

  private cutString(value: string): string {
    const characters = Array.from(value);
    if (characters.length <= STRING_CHARACTERS) {
      return value;
    }
    const more = characters.length - STRING_CHARACTERS;
    return `${characters.slice(0, STRING_CHARACTERS).join("")}… (${String(more)} more characters)`;
  }

  private cutNested(
    value: readonly unknown[] | Record<string, unknown>,
    depth: number,
  ): JsonValue {
    if (Array.isArray(value)) {
      const kept = value
        .slice(0, ARRAY_ITEMS)
        .map((item) => this.cut(item, depth));
      const more = value.length - ARRAY_ITEMS;
      return more > 0 ? [...kept, `… (${String(more)} more items)`] : kept;
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, this.cut(item, depth)]),
    );
  }

  private flattened(value: JsonObject): JsonObject {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        if (Array.isArray(item)) {
          return [key, "… (array)"];
        }
        return [key, isObject(item) ? "… (object)" : item];
      }),
    );
  }

  private fitted(value: JsonObject): JsonObject {
    if (sizeOf(value) <= PAYLOAD_BYTES) {
      return value;
    }
    const entries = Object.entries(value);
    const kept: [string, JsonValue][] = [];
    for (const entry of entries) {
      const more = entries.length - kept.length - 1;
      const next = Object.fromEntries([
        ...kept,
        entry,
        [MORE_KEYS, `${String(more)} more keys`],
      ]);
      if (sizeOf(next) > PAYLOAD_BYTES) {
        break;
      }
      kept.push(entry);
    }
    const more = entries.length - kept.length;
    return Object.fromEntries([
      ...kept,
      [MORE_KEYS, `${String(more)} more keys`],
    ]);
  }
}
