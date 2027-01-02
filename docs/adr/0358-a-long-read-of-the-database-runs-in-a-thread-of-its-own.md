---
status: accepted
---

# 0358 — A long read of the database runs in a thread of its own

[ADR-0351](0351-what-the-device-keeps-is-declared-measured-apart-and-removed-by-proof.md) measures what each table takes. SQLite answers by reading every page of the file, and the list of the session events reads every event. `better-sqlite3` blocks the thread that calls it, and the host answers every click on that thread. Reading the rows a few milliseconds at a time was not enough: one step of SQLite alone, such as the sum of a table, holds the thread for as long as it lasts, and cannot be cut.

**`DatabaseReader` opens a second, read-only connection in a worker thread.** `apart-reader` gets a compiled query, sends the rows back by the thousand and stops. The thread lives for one query, since a measure asks for two or three and the app is then idle for a long time. SQLite in WAL mode lets the host write meanwhile.

**The query does the sums.** The thread sends what the caller shows, one row a table or an index, and one row a session and a month, never each page or each event, so receiving them costs the host nothing it can feel.

**The host bundle ships it as an entry of its own.** `WorkerReadsClient` loads `apart-reader.mjs` beside the bundle, as the watchdog is loaded, or its source in a test. The source imports only `node:worker_threads` and `better-sqlite3`, so Node runs it without a build.

The trade-offs: starting a thread takes some tens of milliseconds, so a short query stays on the main connection. A database in memory cannot be opened twice, so the fake adapters still read on the calling thread.

Set aside: a utility process, as the PTYs have ([ADR-0010](0010-ptys-run-in-a-dedicated-utility-process.md)), which costs more memory for reads that lose nothing when the host stops. ADR-0351 set a worker thread aside for walking the disk, and that stands: a walk waits for the disk threads all threads of a process share, while SQLite reads on the thread that called it.
