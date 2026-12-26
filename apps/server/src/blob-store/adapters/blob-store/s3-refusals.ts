import { type BucketAnswer, shortened } from "./bucket-calls";
import { errorIn, type S3Error } from "./s3-xml";

const REDIRECTION = 300;

const CLIENT_ERROR = 400;

const WRONG_KEY =
  "Use the access key ID and the secret access key shown when the API token was made, not the token's own value.";

const WRONG_PLACE =
  "Check the endpoint and the region: the bucket answers at another address or in another region.";

const ADVICE: Readonly<Record<string, string>> = {
  NoSuchBucket:
    "Check the bucket's name and the endpoint: an R2 bucket in a jurisdiction has its own, such as https://<account>.eu.r2.cloudflarestorage.com for the EU.",
  InvalidAccessKeyId: WRONG_KEY,
  SignatureDoesNotMatch: WRONG_KEY,
  Unauthorized: WRONG_KEY,
  AccessDenied:
    "Give the key the right to read, write, list and delete the objects of this bucket: on R2, an API token with Object Read & Write on it.",
  RequestTimeTooSkewed:
    "Check the clock of the server's machine: it is too far from the bucket's.",
  ObjectLockedByBucketPolicy:
    "Remove the lock rule of the bucket: the server deletes what nothing uses any more.",
  AuthorizationHeaderMalformed: WRONG_PLACE,
};

function textIn({ bytes }: BucketAnswer): string {
  return new TextDecoder().decode(bytes);
}

export function s3ErrorIn(answer: BucketAnswer): S3Error | null {
  return errorIn(textIn(answer));
}

function adviceFor({ status }: BucketAnswer, code: string): string | null {
  return (
    ADVICE[code] ??
    (status >= REDIRECTION && status < CLIENT_ERROR ? WRONG_PLACE : null)
  );
}

export function s3RefusalIn(answer: BucketAnswer): string {
  const error = s3ErrorIn(answer);
  const status = String(answer.status);
  const code = error?.code ?? "";
  const advice = adviceFor(answer, code);
  if (advice !== null) {
    return `${status} ${code || answer.statusText}. ${advice}`;
  }
  const words =
    error === null
      ? textIn(answer).trim()
      : [error.code, error.message].filter((part) => part !== null).join(": ");
  return `${status} ${shortened(words || answer.statusText)}`;
}
