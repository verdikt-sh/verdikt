export const REDACTED = "[REDACTED]";

export const MAX_TEXT_LENGTH = 64 * 1024;

const MAX_DEPTH = 32;

const MAX_VALUES = 100_000;

const UNREADABLE = "[UNREADABLE]";

const TOO_DEEP = "[DEPTH]";

type Walk = {
  seen: WeakMap<object, unknown>;
  depth: number;
  budget: { left: number };
};

function newWalk(): Walk {
  return { seen: new WeakMap(), depth: 0, budget: { left: MAX_VALUES } };
}

const SECRET_KEY_PARTS = [
  "password",
  "passwd",
  "passphrase",
  "secret",
  "apikey",
  "privatekey",
  "authorization",
  "cookie",
  "credential",
  "connectionstring",
  "databaseurl",
  "signature",
  "bearer",
  "jwt",
];

const SECRET_KEY_ENDINGS = ["token", "pwd", "dsn", "pat", "auth"];

const URL_USERINFO = /:\/\/([^\s/?#"'`\\]*)@/g;

const QUOTED_VALUE = String.raw`"(?:[^"\\\r\n]|\\.)*"?|\\"[^"\r\n]*`;

const KEY_END = String.raw`\\?["']?\s{0,4}[:=](?!=)\s{0,4}(?!\[REDACTED\])`;

const SECRET_HEADER = new RegExp(
  String.raw`((?:cookie|authorization)${KEY_END})(${QUOTED_VALUE}|[^\r\n]*)`,
  "gi",
);

const SECRET_ASSIGNMENT = new RegExp(
  String.raw`(?<!:\/\/)((?:(?:password|passwd|passphrase|secret|api[_-]?key|credential)[\w-]{0,64}|token|pwd|auth|signature|[_-]pat|[?&]sig)${KEY_END})(${QUOTED_VALUE}|'[^'\r\n]*'?|[^&\s#;'"]+)`,
  "gi",
);

const SECRET_FLAG =
  /(--[\w-]{0,32}(?:token|password|passwd|passphrase|secret|api-?key|auth)[\w-]{0,16}\s{1,4})(?!-)(?:"[^"\r\n]*"?|'[^'\r\n]*'?|\S+)|(\s-u\s{1,4}[^\s:]{1,64}:)\S+/gi;

const AFTER_ESCAPE = String.raw`(?<=\\[nrtbf]|%[\dA-Fa-f]{2}|\[[\d;]{1,16}m)`;

const WORD_START = String.raw`(?:(?<![A-Za-z0-9])|${AFTER_ESCAPE})`;

const JWT_START = String.raw`(?:(?<![\w-])|${AFTER_ESCAPE}|(?<=(?<![\w-])[\w-]{0,64}[_-]))`;

const PREFIXED_SECRET = [
  String.raw`(?:sk-|gh[pousr]_|github_pat_|glpat-|xox[abeoprs]-)[\w-]{16,}`,
  String.raw`[sr]k_(?:live|test)_[A-Za-z0-9]{16,}`,
  String.raw`npm_[A-Za-z0-9]{36,}`,
  String.raw`hf_[A-Za-z0-9]{30,}`,
  String.raw`whsec_[A-Za-z0-9+/=]{24,}`,
  String.raw`lin_(?:api|oauth)_[A-Za-z0-9]{32,}`,
  String.raw`ya29\.[\w-]{20,}`,
  String.raw`AIza[\w-]{35}`,
  String.raw`(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9])`,
  String.raw`Bearer\s{1,4}[\w.~+/=-]{8,}`,
].join("|");

const JWT = String.raw`eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*`;

const QUERY_KEY = String.raw`(?<=[?&]key=)(?=[^\d\s&]{0,64}\d)[\w.~%+/=-]{20,}`;

const SLACK_WEBHOOK = String.raw`hooks\.slack\.com\/services\/[\w/]+`;

const PRIVATE_KEY = String.raw`-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----(?:[^-]|-(?!----))*(?:-----END [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----)?`;

const KNOWN_SECRET = new RegExp(
  `${WORD_START}(?:${PREFIXED_SECRET})|${JWT_START}${JWT}|${QUERY_KEY}|${SLACK_WEBHOOK}|${PRIVATE_KEY}`,
  "g",
);

const RESET_TOKEN = linkTokenOf("reset");

const WEAK_KEY = /^(?:token|auth|signature|cookie|authorization)/i;

const NOT_A_SECRET = /^(?:true|false|null|undefined)$/i;

const WORD_LIKE_LENGTH = 16;

export function linkTokenOf(page: "invite" | "reset"): RegExp {
  const slash = String.raw`(?:\\?\/|%2F)`;
  return new RegExp(
    String.raw`(?<=${slash}${page}${slash})[\w-]{43}(?![A-Za-z0-9])`,
    "gi",
  );
}

export function isSecretKey(key: string): boolean {
  const normalized = key.toLowerCase().replaceAll(/[^a-z0-9]/g, "");
  return (
    SECRET_KEY_PARTS.some((part) => normalized.includes(part)) ||
    SECRET_KEY_ENDINGS.some((ending) => normalized.endsWith(ending))
  );
}

export function keptLength(text: string, limit: number): number {
  if (text.length <= limit) {
    return text.length;
  }
  let end = limit;
  while (end > 0 && !isWhitespace(text.charCodeAt(end - 1))) {
    end -= 1;
  }
  while (end > 0 && isWhitespace(text.charCodeAt(end - 1))) {
    end -= 1;
  }
  return end;
}

export function redactText(value: unknown): string {
  const text = textOf(value);
  const kept = keptLength(text, MAX_TEXT_LENGTH);
  const bounded =
    kept === text.length
      ? text
      : `${text.slice(0, kept)}[TRUNCATED ${String(text.length - kept)}]`;
  return bounded
    .replaceAll(URL_USERINFO, maskUserinfo)
    .replaceAll(SECRET_HEADER, maskAssignment)
    .replaceAll(SECRET_ASSIGNMENT, maskAssignment)
    .replaceAll(SECRET_FLAG, maskFlag)
    .replaceAll(RESET_TOKEN, REDACTED)
    .replaceAll(KNOWN_SECRET, REDACTED);
}

function textOf(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  try {
    return String(value);
  } catch {
    return UNREADABLE;
  }
}

function maskUserinfo(_match: string, userinfo: string): string {
  const colon = userinfo.indexOf(":");
  if (colon >= 0) {
    return `://${userinfo.slice(0, colon)}:${REDACTED}@`;
  }
  return userinfo === "git" ? "://git@" : `://${REDACTED}@`;
}

function maskAssignment(match: string, key: string, value: string): string {
  if (value.startsWith(String.raw`\"`)) {
    return `${key}\\"${REDACTED}\\`;
  }
  if (value.startsWith('"')) {
    return `${key}"${REDACTED}"`;
  }
  if (NOT_A_SECRET.test(value) || isProseAfterColon(key, value)) {
    return match;
  }
  return `${key}${REDACTED}`;
}

function isProseAfterColon(key: string, value: string): boolean {
  if (!key.includes(":") || !WEAK_KEY.test(key)) {
    return false;
  }
  const bare = value.replaceAll("'", "");
  return (
    bare.length < 4 || (bare.length < WORD_LIKE_LENGTH && !/\d/.test(bare))
  );
}

function maskFlag(
  _match: string,
  flag: string | undefined,
  user: string | undefined,
): string {
  return `${flag ?? user ?? ""}${REDACTED}`;
}

function isWhitespace(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13);
}

export function redact(value: unknown): unknown {
  return redactValue(value, newWalk());
}

export function redactFields(
  fields: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  try {
    copyRedactedFields(fields, { copy, ...newWalk() });
  } catch {
    copy.redactionFailed = true;
  }
  return copy;
}

function redactValue(value: unknown, walk: Walk): unknown {
  if (typeof value === "string") {
    return redactText(value);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  walk.budget.left -= 1;
  if (walk.depth >= MAX_DEPTH || walk.budget.left <= 0) {
    return TOO_DEEP;
  }
  try {
    return redactObject(value, { ...walk, depth: walk.depth + 1 });
  } catch {
    return UNREADABLE;
  }
}

function redactObject(value: object, walk: Walk): unknown {
  const { seen } = walk;
  if (seen.has(value)) {
    return seen.get(value);
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return `[BINARY ${String(value.byteLength)} bytes]`;
  }
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value) {
      copy.push(redactValue(item, walk));
    }
    return copy;
  }
  if (value instanceof Error) {
    return redactError(value, walk);
  }
  const toJSON: unknown = Reflect.get(value, "toJSON");
  if (!isPlainObject(value) && typeof toJSON === "function") {
    return redactValue(Reflect.apply(toJSON, value, []), walk);
  }
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  copyRedactedFields(value, { copy, ...walk });
  return copy;
}

function redactError(error: Error, walk: Walk): Error {
  const copy = new Error(redactText(error.message));
  Object.setPrototypeOf(copy, Reflect.getPrototypeOf(error));
  walk.seen.set(error, copy);
  Object.defineProperty(copy, "stack", {
    value: error.stack === undefined ? undefined : redactText(error.stack),
    writable: true,
    configurable: true,
    enumerable: false,
  });
  if (Object.hasOwn(error, "name")) {
    copy.name = error.name;
  }
  if (error.cause !== undefined && !isEnumerableOwn(error, "cause")) {
    Object.defineProperty(copy, "cause", {
      value: redactValue(error.cause, walk),
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  copyRedactedFields(error, { copy, ...walk });
  return copy;
}

function copyRedactedFields(
  source: object,
  { copy, ...walk }: Walk & { copy: object },
): void {
  for (const key of Object.keys(source)) {
    Reflect.set(copy, redactText(key), redactField(source, key, walk));
  }
}

function redactField(source: object, key: string, walk: Walk): unknown {
  let field: unknown;
  try {
    field = Reflect.get(source, key);
  } catch {
    return UNREADABLE;
  }
  return isSecretKey(key) && field !== null && field !== undefined
    ? REDACTED
    : redactValue(field, walk);
}

function isEnumerableOwn(source: object, key: string): boolean {
  return Object.getOwnPropertyDescriptor(source, key)?.enumerable === true;
}

function isPlainObject(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
