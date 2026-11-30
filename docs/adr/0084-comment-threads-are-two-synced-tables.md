---
status: accepted
---

# 0084 — Comment threads are two synced tables, and what shows is worked out when they are read

The user leaves comments on passages of a task's Markdown documents, for an agent to act on or for later. A comment thread holds the passage it is pinned to and its comments in order; later, an organisation's members will read and answer the same threads on the server.

**A comment thread is a row of `comment_thread`, and each of its comments a row of `comment`, both with the synced base ([ADR-0003](0003-synced-rows-have-app-minted-ids-and-soft-deletes.md)).** `CommentThreadAggregate` holds a thread and its comments, and its repository writes both tables in one transaction, only the rows the change touched. Two people answering the same thread write two rows, so a later sync keeps both answers instead of one row's last writer winning over the other.

**A row's `owner` is its author.** There is no `author` column: `owner` is the local identity the comment was written under, the same a task is written under, and `resolved_by` holds the same kind of id. The name shown beside a comment is not stored: it is the full name of the macOS account, read once per run of the host, given to the comments of the current author, and `Unknown` to any other.

**A deleted comment and an outdated thread are worked out when a thread is read, never stored.** A deleted comment keeps its row with `deleted_at` set, and still shows, emptied, while a later comment of its thread is there; a thread is outdated when its quoted text is no longer found in the document, which only the page that reads the document can tell.

**The anchor is one JSON column, stored versioned.** `anchor_json` holds `{"v":1,"value":{unit,exact,prefix,suffix}}` through `versionedJson`, so a later shape reads the old rows. On the contract the anchor is `{ unit, exact, prefix, suffix }` with no version, where `prefix` and `suffix` are `null` when they were not taken; `unit` is one of `block`, `list-item`, `table-cell`, `code` and `change`.

**Until the server keeps comments, the two tables are the host's only.** They are listed with the tables only the host has, with their SQLite migration only, and move to the synced tables, with their Postgres migration, when the server keeps them. They already carry the synced base, so that move adds no SQLite migration. [ADR-0096](0096-each-writing-module-keeps-its-outbox-labelled-by-organisation.md) replaces this paragraph: the comment module also claims its outbox tables, which only the host has, so its repository runs on SQLite only.

Set aside: one table with the comments in a JSON column of the thread (two people answering one thread would overwrite each other); an `author` column beside `owner` (two ids for one person); a stored tombstone or outdated flag (a value that can disagree with the rows and the document it is worked out from); a Postgres migration now (no server reads the tables yet).

[ADR-0104](0104-the-rows-of-other-members-are-kept-apart-from-what-this-mac-writes.md) replaces, for the rows of other members, the sentence saying a thread is a row of `comment_thread`: theirs live in tables of their own.

[ADR-0133](0133-a-comment-author-is-named-by-their-account-on-the-server.md) replaces the sentence on the name shown beside a comment: every author is named by their account on the server, and the current author is `You` in solo.
