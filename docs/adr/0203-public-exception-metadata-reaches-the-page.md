---
status: accepted
---

# 0203 — Public exception metadata reaches the page

The host hands the page an exception as an `ORPCError` carrying only its code, so a page can choose a copy but not fill it with what the host knows. The refusal of ADR-0202 has to name an organisation and a member that only the host knows.

**An exception says when its metadata is public.** `ExceptionBase.isMetadataPublic` is false by default; a subclass sets it to true when every field of its `metadata` may be shown to the person using the app. The host's RPC server then puts that metadata in the `data` of the `ORPCError` it throws, and leaves `data` out for every other exception, so a path, a token or an internal id never reaches the page by accident. The server does the same for its clients through its own exception middleware.

**The sdk reads the data, typed by code.** `exceptionDataOf(error, code)` in `@repo/sdk/exception-codes` answers the data of `code`, typed and checked against the schema of that code (only a code that carries data can be asked), and `null` for any other error or a data that does not match, so the page never trusts an untyped object. `SERVER.OTHER_MEMBER` is the first such code.

Rejected: putting the values in the message, which the page does not show and could not lay out around a link; a query the page sends after the refusal, which could answer for a state that has already changed; sending every exception's metadata, which would leak what was never meant for the screen.
