# Server insights

What the members of an organization read about its work, as the organization's server gathers it. The module keeps nothing of its own: each view is a query that puts together what the services of the other modules answer, for the work of one member or of everyone. `insights.mapper.ts` decides whose: a session holding the `insights:read` permission reads everyone or the member it asks for, and any other session its own member's work, whatever it asks, with no name of a colleague and nothing of what the server stores. The rule is the one of `PullCostsQuery` (ADR-0300), and the feature `insights-mine` announces it. Every view reads in the slow lane of the database, so that members who open the insights never make the others wait for a connection.

## Language

**Insights**:
What the organization's data says about its members' work: a member reads their own part, an owner or an admin everyone's.
_Avoid_: analytics, dashboard, statistics, report

**Period**:
The run of whole UTC days, today included, that a view of the insights covers: the last 7, 30, 90 or 365 days.
_Avoid_: range, time window, date filter
