# Blob store

Capability: keeps bytes under a name for the other contexts of the server.

They reach it through `BlobStoreService` only. `BlobStoreModule` picks the place from `VERDIKT_BLOB_STORE`: the server's disk, a Google Cloud Storage bucket (ADR-0199) or an S3-compatible bucket such as Cloudflare R2, each a definition listed in `blob-stores.ts` (ADR-0281). `StartupService` checks through `BlobStoreService.ensureWritable` that it can be written before the server becomes ready. The `copy-blobs` command of the CLI makes a blob copy between two blob stores, without the database.

## Language

**Blob**:
The bytes of one document content, of one conversation chunk or of one **Restore mark** of the server storage, which never change once kept.
_Avoid_: file, attachment, object

**Blob store**:
Where the server keeps blobs.
_Avoid_: storage, file store

**Blob key**:
The name under which the blob store keeps a blob, so that no organization reads another's.
_Avoid_: path, blob id

**Blob copy**:
The copy of every blob of one blob store into another, each under the same blob key.
_Avoid_: migration, sync
