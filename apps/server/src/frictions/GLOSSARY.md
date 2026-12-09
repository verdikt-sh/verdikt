# Server frictions

The frictions the members' agents reported, as the organization's server keeps them: one way, from each device, in the `friction` table, read by no one through the API; the operator reads them with SQL (see [self-hosting](../../../../docs/self-hosting.md#frictions)). `ReportFrictionsCommand` carries a report of at most 100, and its handler stores each one through `FrictionRepositoryPort` under the organization `AccountsService.organizationId()` names and the member the session names, once.

## Language

**Friction**:
One sentence an agent reported about what slowed it down, with the task, session, repository, model and Claude Code version it came from. The same thing as the **Friction** the device keeps in its **Friction log**, which the server keeps once per member and id.
_Avoid_: complaint, feedback, issue
