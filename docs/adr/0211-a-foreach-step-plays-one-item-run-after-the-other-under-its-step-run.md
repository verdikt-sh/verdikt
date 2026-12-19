---
status: accepted
---

# 0211 — A foreach step plays one item run after the other, under its step run

A flow sometimes needs the same step once for each thing in a list: each package to upgrade, each ticket of a sprint. A skill step or a script step may now say `foreach:` with a list, and plays once for each of its items, `${{ item }}` standing for the one it plays.

**The list is read when the step starts.** `foreach:` holds a reference or literal text; `StepRunsEntity` has `FlowReferenceDomainService.listed` replace its references with the flow inputs and the outputs of the steps before, then reads the text as a JSON array when it parses as one, else as one item per non-blank line. The items are frozen on the step run of the foreach step, so a later change to an output the list read does not change a step under way. A list that reads `${{ item }}`, a later step, or `${{ item }}` in a step with no `foreach:`, is a flow problem.

**Each item is a step run of its own, under the step run of its step.** An item run is a `flow_run_step` row whose `parent_seq` names the step run of the foreach step, with the same step id and round, its own `seq`, its own session for a skill step and its own step script run for a script step; the item it plays and the list frozen on its parent are kept in `input_json`. Both columns already existed, so no migration is needed. The step run of the foreach step has no session: its status follows its item runs, and the run's current step is the item run being played. Routing (ADR-0208) and `outputsBefore` see only the top-level step runs; an item run is never a play of its own.

**One item at a time.** The next item starts once the one before succeeded, `max_parallel:` accepts only `1`, and parallel items are set aside until a run can play two step runs at once.

**The step's outputs are the list of its items' outputs.** Once the last item ends, the foreach step records, for each key an item recorded or the step declares, a JSON array of each item's value in order, `null` where an item recorded none; an empty list records `[]` for each declared key and goes on. A failed item fails the foreach step with the outputs of the items before it, and its `next:` answers `failed`.

**Every item starts from the same conversation.** With `session: reuse` or `fork` (ADR-0210), each item goes on from the session of the step run before the foreach step, not from the item before it, so the items do not read one another: for an item run, this replaces the rule of ADR-0210 that a step goes on from the step played just before it. Taking back an item's session that was never created goes back to the item before it, or, for the first item, removes the foreach step's run too.

**The item reaches the step as data.** In a skill step's args, `${{ item }}` and `${{ item.<field> }}` become `[item]` and `[item.<field>]`, with the value in a labelled `<output step="<id>" key="item">` block, as an output is (ADR-0207); the block is masked in the views when the list reads a secret (ADR-0209). A script gets the item in `item` on stdin. The sidebar labels each item run with the item's `label` field, or the item itself, shown as `••••` when the list reads a secret (ADR-0209).

Consequences: a flow snapshot saved before this change reads every step with no `foreach:`; the task's list of runs carries, for each item run, its index, the count of items and its label.

Set aside: playing a failed foreach step again from the item that failed, which #376 brings; items that run another flow (#383, #384); the item runs in the task's flow section and graph (#369, #370), which do not exist yet.
