# Server costs

What the work of the members' agents cost, as the organization's server keeps it: each device sends the costs of its member, and pulls back those it may see. `AppendCostsCommand` carries a batch of **Received cost slots** and **Cost sessions**, kept once each under the member the session names, as last sent; the name of a personal flow and of its step, and that of a personal skill, are never kept. `ForgetCostsCommand` deletes what the member who asks sent about some tasks, and leaves a **Forgotten task** for each, which is how a task that goes back to Personal takes its costs out of the totals. `PullCostsQuery` answers what comes after a cursor: the costs of everyone, titles of the sessions included, to a member with the permission `insights:read`, and to anyone else their own whatever they ask. The answer says whose costs it holds. `CostRepository` numbers every row with the organization's sequence, which the server sync hands out, so the signed-in apps are poked when costs arrive. Costs are always kept: they are no stored kind of the server storage (ADR-0300), which only measures them as a **Fixed kind** (ADR-0354).

## Language

**Received cost slot**:
The sum of what the replies of an agent cost over fifteen minutes, in one session, step, skill and model, as the device of a member sent it. It says how many of its replies have no known price, and whether its flow or its skill is personal.
_Avoid_: cost row, usage record, bucket

**Cost session**:
What the device of a member says of a session that has costs: its task, its agent, its title and its **Cost gaps**.
_Avoid_: conversation, session record

**Cost gap**:
A stretch of a session whose cost could not be counted, whole or in part, and why.
_Avoid_: missing cost, error, hole

**Forgotten task**:
A task whose costs one member asked the server to forget. It tells the other devices to delete them too, and the costs that member sends for the task afterwards count again.
_Avoid_: tombstone, deletion marker, deleted task
