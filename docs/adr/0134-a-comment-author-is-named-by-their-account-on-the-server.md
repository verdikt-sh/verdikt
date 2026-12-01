---
status: accepted
---

# 0134 — A comment author is named by their account on the server

[ADR-0084](0084-comment-threads-are-two-synced-tables.md) named the comments written on this Mac after the full name of the macOS account, read once per run of the host, while another member's comments showed the name the **Member directory** holds ([ADR-0105](0105-every-member-reads-the-member-directory-and-resolves-a-thread-they-see.md)). Two Macs of one person could then show two names for them, and a teammate saw a name the author never chose. This replaces, in ADR-0084, the sentence on the name shown beside a comment.

**Once connected, every author is named by their account on the server.** `CommentAuthorService` reads the current author's name from the **Member directory**, like anyone else's, so this Mac and the others show the same name. In solo, or while the directory does not hold the author yet, the current author is `You`; another member it does not know is still `Unknown`.

**The name is chosen on Join and changed only by its member.** The Join form asks for `Your name`, filled with the full name of the macOS account, or the user name on Linux, which `AccountNamePort` reads and `GetAccessLinkQuery` serves as the suggested name; `AcceptAccessLinkCommand` sends what the person typed. Settings › Organization lets a member rename their own account through `account.rename`; no one renames another member. A name is trimmed and holds 1 to 64 characters. A server that predates names drops the one sent on Join and derives it from the email, as before, and does not offer the `member-names` feature, so the app hides `Your name` in Settings.

**A rename reaches the other Macs through the pull.** The server keeps a directory number beside the sync counter, moves it at each rename and pokes the organisation; every pull carries it as `directory`, `null` from an older server. When the number differs from the one the app last saw, `MemberDirectoryService` reads the directory again and publishes `MemberDirectoryChangedEvent`, and the page reads the names again.

Set aside: keeping the macOS name for one's own comments (two names for one person); a synced `member` table (rows and an outbox for what one number says); letting admins rename members (a name is how a person presents themself); asking for the name only in Settings (every comment written before would show the email's name).
