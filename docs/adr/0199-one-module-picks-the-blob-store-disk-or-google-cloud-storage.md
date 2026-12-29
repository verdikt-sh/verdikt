---
status: accepted
---

# 0199 — One module picks the blob store, disk or Google Cloud Storage

The organisation's server kept its blobs on its disk only, and the `documents` and `conversations` contexts each built the disk adapter themselves. A server on Cloud Run loses its disk when its container stops and shares it with no other instance, so it needs its blobs elsewhere, under the same keys.

This partly replaces [ADR-0101](0101-the-server-keeps-blobs-behind-a-blob-store-port-on-disk-first.md), whose port moves out of the `documents` module and gets a second place to write, and [ADR-0112](0112-conversations-are-copied-to-the-server.md), whose `conversations` context no longer binds the port itself. Both stay accepted.

**One module chooses, and the others ask its service.** `apps/server/src/blob-store/` holds `BlobStorePort` and its adapters, and `BlobStoreModule` is the one place that reads which blob store is set. It exports `BlobStoreService` only, which the documents, the conversations, the storage and the startup call. The choice is a table with one entry per blob store, in `blob-stores.ts`, which the CLI's `copy-blobs` command reads too, each loaded only when it is the one set, so a new one is an adapter, an entry and its settings, with the check in `config.config.ts` of which settings go together; no module that uses blobs changes.

**The operator chooses with two settings.** `VERDIKT_BLOB_STORE` is `disk` by default, so an installed server restarts as it was, or `gcs`, with the bucket in `VERDIKT_GCS_BUCKET`. The server refuses `gcs` without a bucket, and a bucket without `gcs`, which would otherwise send the blobs to a disk about to be lost without a word. Changing the setting moves no blob: the `copy-blobs` command copies them first.

**`google-auth-library` for the identity, `fetch` for the calls.** The library reads the service account the server runs as on Google Cloud, or the key file named by `GOOGLE_APPLICATION_CREDENTIALS` elsewhere, so Verdikt adds no setting for a key. It is handed a project id it never uses: with none, it runs the `gcloud` command of the machine to find one before it gives a token, and a slow one takes the whole deadline. The adapter needs five calls of Google's JSON API: upload, read, look up, list and delete. Google's own storage client did worse: in its version 8.4.0 one 503 during a read stops the whole process, with an error nothing can catch, and a call with no answer waits forever; its version 9.0.0 tries again without end.

**A write never replaces.** Each upload carries `ifGenerationMatch=0`, and Google's 412 means the blob is already kept: the first bytes stay, as on disk, in one request and with no race between two instances. It also makes an upload safe to send again after a lost answer.

**A call ends within 8 seconds, after 3 attempts at most.** The app gives up on a request after 10 seconds, so the deadline covers the whole call: the access token, every attempt and the waits between them, 250 ms then twice that. What may pass is tried again: a 408, a 429, a 5xx, and any request that fails without a whole answer, such as a name not resolved, a connection refused or a cut line. A refusal, such as a 401 or a 403, fails at once, with Google's own text in the error. The access token has half of the deadline, and no second try of ours: the library shares one request for it between the calls, and waits without end for a Google Cloud that does not answer, so after that time the adapter drops that request and the next call starts another.

**A missing bucket is an error, never a missing blob.** Google answers 404 to both, and only its text tells them apart: a lookup that reads `The specified bucket does not exist.` fails, where any other 404 means the blob was never kept. Otherwise a deleted bucket would look like documents nobody ever shared.

**A bucket deletes, and has no capacity.** `delete` and `deletePrefix` of [ADR-0194](0194-what-the-server-keeps-and-how-it-deletes.md) delete one object, and every object whose name starts with the prefix and a slash; a 404 on one of them means it is already gone. `deletePrefix` lists them a page at a time and deletes ten at once, each a call with its own deadline, so a large copy takes as many calls as it has chunks. `capacity()` answers nothing, as for no limit: a bucket has no size to fill, so on Google Cloud Storage the alert about a full disk of ADR-0194 never opens and a chunk is never refused for lack of room, and the operator watches the quotas and the bill in Google Cloud.

**The calls stay where ADR-0194 put them.** The look-up of a pushed document's blob runs inside the transaction that writes its row, under the shared lock that keeps its deletion out, and the upload of a chunk under the lock of its copy. On a bucket each is a call over the network, so a slow Google holds that lock and that transaction up to the deadline of 8 seconds, against a blob of that one content or that one copy only.

**The check at startup writes and deletes a probe object.** It is the check of the folder, on a bucket: a server that cannot write there logs Google's own error and stops (ADR-0120). The account needs `roles/storage.objectUser` on the bucket and nothing on the project.

The trade-off: Verdikt maintains a small client of its own rather than Google's, and no test proves the rights of a real account, since the emulator the tests run against checks none.

Set aside: choosing the store from the presence of a bucket, which does not extend to a third one; a `gs://` address, a syntax to learn for one name; a global module that gives out the port, which ADR-0023 rules out; an existence check before each write, one more request and a race.
