---
status: accepted
---

# 0196 — A skill use in a flow says how many steps the flow had

The Insights of an organisation show, for each flow, how many of its starts reached the last step. The server could not tell: a skill use of [ADR-0181](0181-skill-uses-are-appended-on-the-device-and-shared-ones-sent.md) names the step it was called at, never how many the flow has, and a flow gains and loses steps over time.

This completes ADR-0181 and replaces one thing in it: "The table has no index beyond its key and no foreign key: nothing reads it yet". The rest of it stays accepted.

**A skill use in a flow carries the number of steps the flow had when it started.** It is `flow_steps` on Postgres. A start whose uses reach that step reached the last one, whatever the flow became since. It is null on a skill use from an app too old to tell; the server then takes the highest step it ever received for that flow.

**The table has one index beyond its key, on the organisation and the time of the use.** The Insights read the uses of a period. It still has no foreign key.

Set aside: reading the flow's definition on the server, which does not hold it and would judge an old start by today's steps; the app saying "this was the last step", which a start stopped before it never tells, and which hides how long the flow was.
