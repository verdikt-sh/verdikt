# Server documents

The content of the documents the members of the organization share, as its server keeps it: each **Document content** once, named by its fingerprint, in the **Blob store** (ADR-0101, ADR-0199). `UploadDocumentCommand` takes the bytes of a document, checks their fingerprint, that the **Document settings** keep its kind and size, and that a markdown or HTML one is text, and puts them in the store once; `ListTaskDocumentsQuery` lists the live documents of a task a member may see, and `ReadDocumentQuery` gives one of them back, only when its kind is among those the app names in `kinds`, Markdown and HTML alone for an app that names none, and never a markdown or HTML row whose content is not text (ADR-0007), markdown and HTML as plain text, an image or a PDF as its own media type and any other file as bytes, always sandboxed and as an attachment, its kind in a header (ADR-0100, ADR-0191). `GetDocumentSettingsQuery` gives the settings to `account.me`, so the app shares only what the server keeps. The rows of the documents are written by the server sync through `document.save`, which `DocumentsService.hasBlob` lets through only when the content is stored. The same sync erases a blob through `DocumentsService.eraseBlob` once a storage policy deleted the last live document that had it (ADR-0194).

## Language

**Document content**:
The bytes of a document as its author last sent it, which the server keeps once per organization and fingerprint, whatever the documents that share it.
_Avoid_: document body, document version, revision

**Document settings**:
The kinds of document the server keeps, Markdown and HTML always among them, and the size, at most 100 MiB, it keeps them up to, read from its `document-settings` server setting, with defaults while it has none. An upload or a `document.save` outside them is refused, and the app holds the same settings as its own [Document settings](../../../../packages/core/src/modules/shareable-document/GLOSSARY.md).
_Avoid_: document policy, upload limits

**Kept kind**:
A document kind the document settings list: markdown, HTML, image, PDF or other file.
_Avoid_: allowed type, accepted format
