# Server documents

The content of the documents the members of the organization share, as its server keeps it: each **Document content** once, named by its fingerprint, in the **Blob store** (ADR-0194). `UploadDocumentCommand` takes the bytes of a document, checks their fingerprint and that they are text, and puts them in the store once; `ListTaskDocumentsQuery` lists the live documents of a task a member may see, and `ReadDocumentQuery` gives one of them back as plain text, its kind in a header (ADR-0100). The rows of the documents are written by the server sync through `document.save`, which `DocumentsService.hasBlob` lets through only when the content is stored.

## Language

**Document content**:
The text of a document as its author last sent it, which the server keeps once per organization and fingerprint, whatever the documents that share it.
_Avoid_: document body, document version, revision
