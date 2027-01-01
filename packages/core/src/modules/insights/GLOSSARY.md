# Insights

What a member reads about the work of the organisation they show: an owner or an admin everyone's, anyone else their own, which the server decides and announces with the feature `insights-mine`. The module keeps nothing on this device: each view is a query that reads the organisation's server through `ServerService.callInsights`, or `ServerService.offered.storage` for the storage and its policies. `StorageStatusService` keeps in memory the **Storage status** of each connected organisation: it reads it again at each check of the server and each time a pull shows the server's **Storage number** moved, streams them, with that number, to the screen through `InsightsService`, and publishes `StorageStatusReadEvent`. The page reads the storage it shows again when that number moves (ADR-0095).

## Language

**Insights**:
What the organisation's data says about its members' work, a member reads their own part, an owner or an admin everyone's.
_Avoid_: analytics, dashboard, statistics, report

**Period**:
The run of days, up to today, that a view of the insights covers: the last 7, 30 or 90 days, or the last year.
_Avoid_: range, time window, date filter

**Storage status**:
Whether an organisation's server is running out of storage, and since when; an owner or an admin also reads each open **Storage alert**.
_Avoid_: storage health, disk status
