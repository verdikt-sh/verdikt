---
status: accepted
---

# 0266 — A blob store is one definition, and an S3-compatible bucket is the third

An organisation that runs its server on a machine of its own, outside Google Cloud, wants its blobs elsewhere than on that machine's disk, on Cloudflare R2 first. Issue [#116](https://github.com/verdikt-sh/verdikt/issues/116) planned no provider but Google, and left another one to be a module that whoever needs it adds. That need is here, and most providers speak the API of Amazon S3, so one adapter serves them.

This partly replaces [ADR-0199](0199-one-module-picks-the-blob-store-disk-or-google-cloud-storage.md), which stays accepted: the end of its "One module chooses", where a new blob store was also an edit of the core's `config.config.ts`, and its "The operator chooses with two settings". Everything else it decided holds for S3 too: a write never replaces, a call ends within 8 seconds after 3 attempts at most, a missing bucket is an error, a bucket has no capacity, and the check at startup writes and deletes a probe.

**A blob store is a definition and an adapter.** `<kind>.blob-store.ts`, beside the adapters, gives `defineBlobStore` its kind, its label, a schema whose keys are its environment variables, the setting that an address of `copy-blobs` replaces, and how to open it. `blob-stores.ts` lists the definitions, and takes from them the choice, the refusals and the usage of `copy-blobs`. A fourth blob store is those two files and one line of that list, plus its variables in `docker-compose.yml`, which passes each to the container by name, and its section in `docs/self-hosting.md`.

**The core no longer knows the blob stores.** `VERDIKT_BLOB_STORE` and the settings of each store belong to the server's `blob-store` context, and `CoreConfigService.findSetting` reads a setting that a module declares itself. `server-environment.ts` joins the core's validation and the chosen store's, since Nest keeps only what the validation returns and would lose a setting of an `.env` file. The settings of a bucket the server would not use are still refused, for every store but the default one, whose folder the compose file always sets. An address of `copy-blobs` obeys the rule of the setting it replaces, so a relative folder, which it took before, is refused.

**The kind is `s3`, with a whole endpoint.** It names the API, not Cloudflare. The endpoint is a setting rather than an account id, because a bucket of R2 in a jurisdiction, such as the EU, has an endpoint of its own. It must use `https` away from the machine. The settings start with `VERDIKT_S3_`, not `AWS_`, so that the server never takes the keys of another account by accident.

**`aws4fetch` signs, `fetch` calls.** The library is small and has no dependency, and it leaves the deadline, the attempts and the errors, which Amazon's own client would decide for us, to `bucket-calls.ts`, taken out of Google's adapter and shared by both, as `bucket-blobs.ts` shares the probe, the listing and the deletion of a prefix. Two answers of S3 differ from the general rule: a 501 is final, and a 409 `ConditionalRequestConflict`, another write in progress on that key, is tried again. The adapter signs the SHA-256 of each body, which the bucket checks, and follows no redirection, which would carry a blob to another host. Of a refusal it keeps the code and the message only, since the rest of that answer repeats the access key.

**A missing bucket is told from a missing blob by its code.** `If-None-Match: *` makes the write that never replaces, and 412 means the blob is already kept. `HEAD` answers 404 with no body, so a lookup that fails asks again with `GET`, within the same deadline, whose code is `NoSuchKey` or `NoSuchBucket`. An answer to a listing that holds no list, such as the page of a proxy, is an error and never an empty bucket.

The trade-off: the tests run against Versity Gateway, a local S3 server, which proves neither the rights of a real token nor the codes of R2 itself. `copy-blobs` reaches two S3 buckets only when they share an endpoint and a key.

Set aside: an `r2` kind, the same adapter under a narrower name; finding the definitions with `import.meta.glob`, which saves one line and hides the list from the reader and from `tsx`; the bucket in the host name rather than in the path, until a provider needs it; multipart uploads, since a blob is 100 MiB at most and R2 takes 5 GiB in one request.
