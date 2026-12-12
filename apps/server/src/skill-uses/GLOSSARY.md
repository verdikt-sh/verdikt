# Server skill uses

The skills the members of the organization called in its tasks, as the organization's server keeps them: one way, from each device, and counted for the owners and admins in the Insights of the organization (ADR-0181). `AppendSkillUsesCommand` carries a batch of them, and the server keeps each one once, under the member who sent it. It keeps a level and a caller as they came, as text of up to 64 characters, even one it has never heard of, so that a newer app loses none of its uses (ADR-0007), but refuses a batch with a use whose level or flow level is `personal`, which `PersonalSkillUseException` raises, and keeps none of it (ADR-0181).

## Language

**Received skill use**:
A shared skill use the server keeps for its organization, under the member whose device sent it (ADR-0181).
_Avoid_: skill event, usage record, telemetry

**Flow start**:
One time a flow began in a task, which the Insights page shows as a "Flow run": the received skill uses that carry the same run id, counted once one of them is at the first step. It reached the last step when one of them is at the last step the flow had then or, when the app that sent them did not tell how many, at the highest step ever received for that flow (ADR-0196).
_Avoid_: flow run, flow execution, flow session
