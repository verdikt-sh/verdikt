# Server insights

What the owners and admins of an organization read about its work, as the organization's server gathers it. The module keeps nothing of its own: each view is a query that puts together what the services of the other modules answer, and only a session holding the `insights:read` permission asks for one.

## Language

**Insights**:
What the organization's data says about its members' work, gathered for its owners and admins.
_Avoid_: analytics, dashboard, statistics, report

**Period**:
The run of whole UTC days, today included, that a view of the insights covers: the last 7, 30, 90 or 365 days.
_Avoid_: range, time window, date filter
