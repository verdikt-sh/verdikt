---
status: accepted
---

# 0101 — The server keeps blobs behind a blob-store port, on disk first

[ADR-0100](0100-a-document-goes-up-as-a-synced-row-and-a-blob-named-by-its-hash.md) sends the content of a document apart from its row, named by its hash. The server must keep those bytes somewhere that an organisation can host on disk today and on S3 later, and must never leave a row without its content.

**A port of the server's `documents` module.** (Since moved to a module of its own by ADR-0194.) `BlobStorePort` has four calls: `put(key, bytes)`, which keeps the first bytes given for a key and writes nothing for a key it holds; `get(key)`, the bytes or nothing; `has(key)`; and `ensureWritable()`. The key is `<org_id>/<hash[0..2]>/<hash>`: an organisation never reads another's blob, and no folder grows past what a file system lists well. Bytes travel whole, not streamed: a document holds at most 5 MiB, and the server checks the hash of exactly what it read.

**On disk first.** `DiskBlobStoreAdapter` writes under `VERDIKT_BLOB_DIR` (`/var/lib/verdikt/blobs` by default, an absolute path), to a temporary file renamed into place, in folders only the server's user reads, so a crash never leaves half a blob under its key. The compose file mounts the `blob-data` volume there, and the image creates the folder for the `node` user. A setting with a default rather than a required key lets a server installed before documents were shared restart without a new setting. Every place that starts a server for development or tests sets it, since the default is not writable there. `InMemoryBlobStoreAdapter` serves the tests that need no disk, and the same contract runs against every adapter of the port.

**The server refuses to start without a place to write.** Startup calls `ensureWritable()` after the migrations and before anything else: a server that cannot write a probe file under its folder stops, and says to set `VERDIKT_BLOB_DIR` (ADR-0194 says what it checks when the blobs are in a bucket). A volume that cannot be written is found at deploy time, not at the first upload.

**The database and the volume are backed up together.** The rows say which documents exist and the blobs hold their content; the self-hosting guide says to back up the volume with the database.

Set aside: the bytes in Postgres, which would grow the database and its backups with content the port keeps apart, while the product names a blob store; an S3 adapter now, which no step asks for yet and which the port leaves room for.
