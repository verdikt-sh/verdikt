# Task panel

A task panel is what a task showed when the user left it: its right panel's open tabs in their order, the tab in front, the panel's width and its search, its view position, and the session the user was last on; the page brings it back when the user comes back to the task. The page keeps a copy on the device for the first frame and sends each change to the host, which keeps the newest copy of each task in a table only it has (ADR-0025, ADR-0159); archiving a task forgets its panel. `TaskPanelService` keeps a copy, lists them and forgets a task's; `KeepTaskPanelCommand` and `ListTaskPanelsQuery` serve the page.

## Language

**Task panel**:
What one task showed when the user last left it, its right panel and how far its task view was scrolled, kept so that coming back to the task brings it back as it was.
_Avoid_: panel state, saved layout, workspace

**Tab**:
One document open in a task panel, with its view, the place the user reached in it and the thread they had open.
_Avoid_: open file, editor, pane

**Active tab**:
The tab in front of a task panel, the one its document shows.
_Avoid_: current tab, selected tab, focused tab

**Closed tab**:
A tab the user closed in a task panel, kept with its place among the tabs until the page is loaded again.
_Avoid_: recent file, history, dismissed tab

**Reading position**:
How far the user scrolled in a tab's document, kept with what it was measured on so that it applies only to the same one: an HTML page's lasts as long as its tab, another document's until the page is loaded again, for a closed tab the user reopens.
_Avoid_: scroll state, offset, bookmark

**View position**:
How far down the user had scrolled the task view of a task when they left it.
_Avoid_: task scroll, view offset

**Last session**:
The session the user was last on in a task, or none while they were on the task view.
_Avoid_: current session, active session, open session
