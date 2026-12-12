---
status: superseded by ADR-0188
---

# 0082 — A hidden tab keeps no `.html` frame, and a shown one draws it again

[ADR-0074](0074-the-panels-tabs-live-in-the-url-and-belong-to-one-task.md) decided that each open tab keeps its reader mounted, hidden by React's `<Activity>`. That holds for the `.md` reader and the code reader, and it is replaced here for the `.html` reader only, whose rendered page is a live frame of [ADR-0080](0080-an-html-document-renders-in-a-sandboxed-frame-on-its-own-scheme-and-receives-its-content-by-message.md). A frame kept behind another tab keeps running the report's scripts, and under `<Activity>` hidden no effect listens, so a frame that loaded while its tab was hidden never received its document, and one that came back never said "ready" again, so the find bar counted nothing.

**The `.html` reader mounts its frame only while its tab is shown.** The reader receives whether its tab is shown. A hidden tab holds no frame: its scripts stop, and the page's `message` listener is removed. Showing the tab again draws a new frame, which goes through the handshake of ADR-0080 from the start: the report's scripts restart and its scroll returns to the top. The find count is taken again once the new frame has its document. The other readers stay mounted as ADR-0074 says.

This changes one sentence of ADR-0074, "hidden readers stay mounted" and the `<Activity>` line, for the `.html` frame. ADR-0074 stays accepted: the URL as the only source of the tabs, the guard that ties them to one task, and the other readers are unchanged.

Set aside: keeping the frame mounted and hidden (the scripts keep running, and the handshake and the find count break as above); keeping the frame and redoing the handshake on return (a report that holds state in its scripts would then restart anyway, behind a frame nobody sees, at the cost of its memory and CPU); saving and restoring the report's scroll (the sandbox gives the page no access to the frame's document, and the report's own state could not be restored in any case).
