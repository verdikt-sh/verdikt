# Server skill uses

The skills the members of the organization called in its tasks, as the organization's server keeps them: one way, from each device, read by no one for now (ADR-0165). `AppendSkillUsesCommand` carries a batch of them, and the server keeps each one once, under the member who sent it.

## Language

**Received skill use**:
A shared skill use the server keeps for its organization, under the member whose device sent it (ADR-0165).
_Avoid_: skill event, usage record, telemetry
