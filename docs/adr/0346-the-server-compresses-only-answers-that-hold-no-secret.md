---
status: accepted
---

# 0346 — The server compresses only answers that hold no secret

The server sent every answer plain. On a slow link, a first pull of the shared work takes several times longer than the same pages compressed, and the apps already installed accept gzip.

**Compressing is opt-in, by procedure.** The server compresses the pulls of shared work and of costs, the list of a task's documents and the text documents. A procedure added later stays plain until someone adds it to that list, because a secret compressed beside text someone else chooses can be guessed from the size of the answer (BREACH). Sign-in, links, members and devices stay out. So do images, PDFs and conversation chunks, which are already compressed.

**An answer is compressed whole, before it is sent.** Its size is bounded already ([ADR-0342](0342-a-pulled-page-is-bounded-by-its-size.md) for a page, the document limit for a document), so the server can give the length of what it sends: an app that receives less refuses the answer, and no compression stream outlives a client that leaves.

**An answer under 1 KiB or over 8 MiB stays plain.** The small one fits in one network packet either way. The large one, a document, would keep the app waiting for its first byte on a slow server, up to the time limit of the call.

**The level is the cheapest one.** Level 3 sent 7% fewer bytes for half as much work again.

The trade-off: the server spends processor time on each large answer, off its main thread, and holds both forms in memory for a moment. A page can hold a member's private task beside a comment of another member, so someone who can both write comments and watch the member's encrypted traffic learns a little more from its size than before. No token or password is ever in it.

Set aside: leaving compression to the reverse proxy, which most installations would never set up and which would compress the sign-in answers too; a compression library, since Node has gzip; compressing one answer at a time and sending the others plain, which left nine pages in ten uncompressed when many devices pulled at once.
