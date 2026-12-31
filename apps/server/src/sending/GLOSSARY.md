# Server sending

What an organization decided about the data its members' devices send to its server, and what those devices say they send (ADR-0354). `SetSendRuleCommand` sets a **Send rule** and publishes `SendRulesChangedEvent`; `GetSendRulesQuery` gives every member the rules with the kinds that are full, which it reads from the server storage. `ReportSendingCommand` keeps the **Send report** of a device, and `GetSendCoverageQuery` puts the reports together into the **Send coverage** an owner or an admin reads. The apps enforce the rules: this server refuses nothing because of them.

## Language

**Send kind**:
One kind of data the devices of the members send to this server, such as the conversations, the documents or the costs. It is not a **Stored kind** of the server storage: the server may keep two kinds of what one sends.
_Avoid_: data type, category, stored kind

**Send rule**:
What an organization decided for one **Send kind**: required, left to the member, or never. The load of the computer is never required.
_Avoid_: policy, permission, consent

**Send report**:
What one signed-in device last said about each **Send kind**: whether it sends it.
_Avoid_: status, heartbeat, telemetry

**Send coverage**:
For each current member and **Send kind**, whether their devices send it, do not, or whether it is not known since none said so.
_Avoid_: compliance, adoption, audit
