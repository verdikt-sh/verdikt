# Problem report

A problem report tells Verdikt's maintainers what went wrong on this device, without what the user keeps private.

`ProblemReportService.gatherDiagnostics` answers a client with the **Diagnostics** of the session on screen, and with each **Hidden value** taken out of them. `DiagnosticsService` asks each source for its section: the versions, the screen the client names, the events of the session (`SessionService.eventsOf`, a name, a time and a status, never a payload), the names of the environment variables the session was given (`SessionService.environmentNamesOf`) and, through `LogDigestService`, the last lines of `main.log` and `host.log`, read by the `DiagnosticFilePort` (`NodeDiagnosticFileAdapter`, and `FakeDiagnosticFileAdapter` for the tests). A source that fails leaves its section "not available" and is logged. `LogDigestService` splits the lines into each **Recent action** and the rest, errors first and the lines of a failed request before them, and keeps of each line only names of a known shape and a message that is one of Verdikt's own (`LOG_MESSAGES`; any other reads "another message"), with the details of a closed list (`LOG_DETAILS`: exit, status and error codes, attempts, counts, sizes and durations), each only as a number or the name of a signal, so no prompt can come out. `SCREENS` lists the screens the same way. `DiagnosticsVO` renders the text as a code block, at most 40,000 characters. `CleanerService` lists what the device knows to be private and opens the one `Cleaner` through which every text passes: the user's words, the rendered **Diagnostics** as a whole, what Claude reads and what it writes, apart from the issues Claude reads, which are public already. `scrub` of `@repo/logging` does the hiding, harder in what Verdikt made than in the user's words. When a source of what is private cannot be read, the members of a connected organisation and each **Unreadable session** of the [server module](../server/GLOSSARY.md) included, there are no **Diagnostics** rather than badly cleaned ones (ADR-0197): the gathering fails, Claude and the search are left out, and the user's words are still drafted, cleaned of all that could be listed. Only a repository whose folder is gone does not count: the remote hidden is then the one its tasks remember, if any.

`ProblemReportService.draft` turns the user's words and the **Diagnostics** into a **Draft**, cleaned the same way: `ProblemReportVO` titles it from the first sentence of the words, which it never rewrites, and renders the body to post, where each part names who added it, Verdikt or the agent that wrote it, and a last line says the issue came from the app. `ProblemReportService.createIssue` posts what the user reviewed, unchanged, through the `IssueTrackerPort`: `GhIssueTrackerAdapter` runs the user's own `gh` (`FakeIssueTrackerAdapter` for the tests). `ProblemReportService.formLink` is for a user without `gh`: `IssueFormVO` builds the **Issue form link**, and hands over apart what an address has no room for, to paste.

`ProblemReportService.watchWriting` has an agent rewrite a **Draft**, through two isolated prints of the default agent, or else of the first installed one that can print, which `AgentProviderService.foundPrinter()` gives and `ProblemReportService.writerAgent()` names to the clients, or `null` when there is none and the words go as they are (see [Agent provider](../agent-provider/GLOSSARY.md)), both given cleaned text: the first gets the **Draft**, the second the user's words alone, with the issues to compare them with, public and sent as they are. `WriteReportService` asks the first for a title, a type, the added sections and the words to search, which the `IssueTrackerPort` looks up among the open issues, the closed ones and the open pull requests; the second names each **Possible duplicate** among what was found. The words of the user never change, and any failure leaves the **Draft** as it was. The preferences choose who writes, whether `gh` posts, and whether each **Recent action** is attached (ADR-0198). `ProblemReportService` also hands the session module the **Diagnostics** an agent asks for with its **Agent command**.

## Language

**Problem report**:
What a user sends Verdikt's maintainers about something that went wrong: their words and the **Diagnostics**.
_Avoid_: bug report, crash report, feedback, ticket

**Diagnostics**:
The text that describes the state of Verdikt on this device for a **Problem report**: versions, screen, session events, environment, recent actions and log lines, cleaned of each **Hidden value**.
_Avoid_: debug info, support bundle, dump

**Draft**:
A **Problem report** not sent yet: a title, a type and sections, each marked with who wrote it, for the user to review and edit.
_Avoid_: preview, template

**Possible duplicate**:
An issue or pull request already on Verdikt's tracker that the agent finds about the same problem as a **Draft**.
_Avoid_: similar issue, match

**Issue form link**:
A link to GitHub's new issue form that carries a **Draft**, for a user to send it from their browser.
_Avoid_: prefilled URL, browser URL

**Hidden value**:
A private value taken out of a **Problem report** and replaced there by its kind, such as a repository name or a secret.
_Avoid_: redaction, masked value

**Recent action**:
Something the user just did in Verdikt, such as a screen opened or a command run, recorded by its kind and name without what it was done on.
_Avoid_: breadcrumb, telemetry event
