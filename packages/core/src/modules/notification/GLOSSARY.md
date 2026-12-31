# Notification

Notification is how the host tells the user, in the window, through the system or through a **Notifier tool**, that something needs them, went wrong or is done, in a session, a flow, an automation or an organisation, and which of these **Notification events** they want to hear about.

`SessionNotificationService` handles the session module's `SessionReplyFinishedEvent`, `SessionInputNeededEvent`, `SessionReplyFailedEvent` and `SessionProgramFailedEvent`, `StepNotificationService` the flow module's `FlowStepSuspendedEvent`, `FlowBudgetReachedEvent`, `FlowStepFailedEvent`, `FlowStepHeldEvent`, `FlowRunInterruptedEvent` and `FlowRunEndedEvent`, `CommandQuestionNotificationService` the command question module's `StepQuestionAskedEvent`, clearing each question once it is no longer open, `CommentNotificationService` the comment module's `CommentsPulledEvent`, `StorageNotificationService` the insights module's `StorageStatusReadEvent`, `TaskStartNotificationService` a worktree or a launch script that failed, `AccountNotificationService` an agent account that signed out, `UnsentNotificationService` the writes a server refused for good, and `ServerNotificationService` a server out of reach for an hour. Each names the **Notification event** it tells and says nothing when `NotificationPlaceService` finds no place that wants it, neither this device, whose choices are the preference `deviceNotifications`, nor a **Notifier tool**, whose choices are its row, so the host filters what reaches the main process (ADR-0155, ADR-0336). `NotificationTextDomainService` writes the title, subtitle and body of each **Notification** but those of an **Automation problem**, from the session's and the task's titles, which `SessionService.titleOf`, `TaskService.titleOf` and, for a **Member task**, `TeamService.titleOf` answer, and from the author's name in `ServerService.memberNames()`: for a session, the title is the session, the subtitle says what happens (`Finished`, `Needs your permission`, `Has a question`) and names the **Variant** or item of a foreach step the session plays, which `FlowService.itemLabelOf` gives, and the task only when its title differs from the session's, and the body is plain text cut on a word near 180 characters, never empty; for a step of a flow run that is **Suspended**, or a merge step that waits for a **Version choice**, the title is the flow (`/<name>`), or, for a step of a **Child run**, its trail, the labels from the variant or the flow step that started that run down to the step (`careful › review`), which `FlowService.trailOf` gives, the subtitle says `Has a question` for an **Ask step** or `Needs your approval` for a step that needs an **Approval**, and the body is the question or what the step will run, told once per step run; a variant stopped at its **Budget** says `Budget reached` and its label; a step that failed says `Failed`, its step, its item when its trail does not name it, and its failure, or `Needs you` and how often the run went back when the **Loop limit** stopped it there, and a run that ended says `Finished` or `Failed`. A **Finished reply** of a step session whose step already ended, or whose run is over, is not told: the flow tells what comes next. `NotificationDeliveryService` hands each one to the **Notifier**, unless it is about a session or a flow step of a task that is off, which `TaskService.stateOf` tells just before, and logs a delivery that fails without failing the event; it also runs what concerns one flow run in the order of its events, so a notification is never cleared before it shows. The **Notifier** keeps one **System notification** per session, a newer one replacing it unless it needs the user and the newer one is a finished reply, and `SessionNotificationService` clears it on the session module's `SessionViewedEvent` (ADR-0168). `StepClearanceService` clears what a flow no longer waits for: the question of a step on `FlowAskClosedEvent`, the failed steps of a run once it goes on (`FlowStepStartedEvent`, unless `FlowService.waitsOnFailedStep` says the start itself failed) or ends (`FlowRunEndedEvent`, or `ChildRunEndedEvent` for a **Child run**), all the steps of a run told on `FlowRunStoppedEvent`, which leaves those of its sessions, and all the steps and sessions of a task told on the task module's `TaskStateChangedEvent` that turns it off, as an archive does. A budget reached and a run that ended wait for nothing, so they stay until the run is stopped or the task turns off, and a comment always stays. A step that fails again first clears the failure before it, so it is told again. A **Finished reply** is announced only after the session stayed quiet after its Stop (ADR-0157). A comment is told once: `CommentNotificationService` keeps one **Notified comment cursor** per organisation and tells only the comments past it, of a document of the user or of a thread they wrote in, in the order the server numbered them; the first pull of an organisation only sets the cursor, to how far the server's numbers reached, each later page moves it to the page's own **Cursor**, the last number the page covers, so a pull of several pages misses none, and it goes back only after a **Server rollback** (ADR-0154, ADR-0324); it also keeps each comment that concerns the user as a **Notified comment**, written with the cursor before anything is shown, on this device only and never cleaned, so a comment already told is not told again when it comes back edited (ADR-0263). A **Storage alert** is told once, to an owner or an admin only: `StorageNotificationService` keeps each as a **Notified storage alert**, even with the event off, and takes its words from the `sayStorageAlert` the host passes to `CoreNotificationModule.forRoot`, the same the page shows. The **Notifier** is the `NotifierPort`: `DelegatedNotifierAdapter` hands every call to the delegates the host passes to `CoreNotificationModule.forRoot`, which the host's `NotificationChannel` carries to the main process as `HOST_NOTIFY`, and `FakeNotifierAdapter` keeps them for the tests. The automation module has `NotificationService` tell an **Automation problem** and clear it: the automation module gives the words, `AutomationProblemTextDomainService` makes the **Notification**, and an automation has one for its pause, one for its **Stopped trigger** or its broken tool, which opens the automation, and one for its **Held** occurrence, which a newer one held for the same thing keeps; it also answers `QuietTaskSource`, a port the notification module declares, so that the success of a **Quiet task** is told as its own event, off at first, and neither module reads the other's tables, as ADR-0230 does for the **Holders**. `NotificationService` answers the **Notification permission**, sends a test notification and opens the system's notification settings on macOS, which `GetNotificationPermissionQuery`, `TestNotificationCommand` and `OpenNotificationSettingsCommand` expose to the page.

What a **Notifier tool** gets goes through `NotifierToolSendService`: it fills the inputs the tool declares, holds the notification in `HeldNotificationService` until the user is **Away** when the tool is set so, reads the settings of the tool again before it sends one that was held, runs the tool through `ToolService.tell`, and has the device tell what the tool could not. A notification that asks something carries its question, which `QuestionAskService` finds for a tool or a command; the tool then waits, at most twenty at once, and what it prints goes to `NotificationAnswerService`, which answers the step, the question or the session as the user would. `NotifierToolMessageService` masks and cuts the words, and offers no choice for a command or a tool the message cannot show whole, nor anything while the secrets cannot be read. Clearing a notification stops the tools that wait on it, except when the user only viewed the session, which drops the held news and leaves the questions. Turning an answer off stops the tools that wait for one. `PresencePort` tells whether the user is **Away**: `DelegatedPresenceAdapter` asks the main process, and `FakePresenceAdapter` answers in the tests (ADR-0336).

## Language

**Notification**:
One message Verdikt gives the user about a **Notification event**, on this device or through a **Notifier tool**, with the **Notification target** a click opens: on this device, a **Notification banner** while the window is in front, else a **System notification**.
_Avoid_: alert, poke

**Notification event**:
What a **Notification** is about, among a fixed list in four groups (needs you, went wrong, done, organisation), which the user turns on or off for this device and for each **Notifier tool** (ADR-0336).
_Avoid_: notification type, topic, trigger

**Notifier tool**:
A personal tool whose header says `notifier: true` and that the user added, which gets the **Notifications** they chose and may bring back their answer (ADR-0336).
_Avoid_: channel, integration, webhook

**Away**:
How Verdikt sees a user who is not at this device: its screen is locked, nothing was typed or moved for five minutes, or the system cannot tell (ADR-0336).
_Avoid_: idle, absent, offline

**System notification**:
How a **Notification** shows outside the window: through macOS's Notification Center, or through the desktop's notification server on Linux, a click on it bringing Verdikt to the front, at most one per session (ADR-0156, ADR-0168).
_Avoid_: native notification, OS notification, macOS notification

**Notification banner**:
How a **Notification** shows inside the window, at its top right, while the window is in front and its **Notification target** is not already on screen; at most one per session, and one per comment, with a **Pending request** outranking a **Finished reply**.
_Avoid_: toast, in-app notification, snackbar

**Notifier**:
What shows a **Notification** on this device, as a **Notification banner** or a **System notification**, and tells the **Notification permission**; in the app, the main process, which also drops an id it already showed, unless a **Notification scope** that covers it was cleared since, and keeps one sound per burst (ADR-0155), and holds one **System notification** per session (ADR-0168).
_Avoid_: notification center, push service

**Notification permission**:
Whether the system lets Verdikt show its **System notifications**: unknown until one was shown, allowed or blocked, blocked from the start on a Linux without libnotify (ADR-0156).
_Avoid_: notification access, authorisation

**Notification target**:
The session, a step of a flow run (**Suspended**, waiting for a **Version choice**, failed, or the last step of a run that ended), the comment thread of a document, the storage of an organisation, an automation, or one of its **Held** occurrences, a task, the agents, the unsent work of an organisation or the organisation itself, a click on a **Notification** opens.
_Avoid_: deep link, destination, action

**Notification scope**:
Which **Notifications** to clear at once: one by its id, those of a session, the failed steps of a flow run, all the steps of a flow run, the steps and sessions of a task, or an automation with its **Held** occurrences. Clearing it closes the **System notifications** it covers and lets each be told again.
_Avoid_: notification filter, notification group

**Quiet task**:
A task whose first flow run ending in success is told only when the user turned that **Notification event** on, because a **Schedule** or a **Trigger event** started it and nobody waits for it. A question, a failed step, a failed run and a run the user starts there later are told as for any task.
_Avoid_: silent task, muted task, background task

**Notified comment cursor**:
The highest number the server gave a comment this device already took into account for its notifications, one per organisation, which only moves forward (ADR-0154), except after a **Server rollback**, which sets it back to 0 (ADR-0324).
_Avoid_: last notified comment, seen cursor, notification watermark

**Notified comment**:
A comment that concerns the user and that this device already took into account for its notifications, whether it was told or not, so it is never told again (ADR-0263).
_Avoid_: seen comment, told comment, announced comment

**Notified storage alert**:
The last **Storage alert** of one organisation and one subject this device already took into account for its notifications, so one that stays open is told once.
_Avoid_: seen alert, alert history
