# Port

The network ports a task's programs may listen on, so that two tasks of the same repo never fight over one. `PortService` gives each task a port range of its own the first time it is asked, and the same range every time after, until the task is archived and its range is given back for the next task to take (ADR-0090). A "port" here is a network port of this device, never a port of the hexagonal architecture. Each range is one row of a table only the host has (ADR-0025).

## Language

**Port range**:
The ten network ports in a row that belong to one task, from its base port up, and to no other task.
_Avoid_: port block, port pool, allocation

**Base port**:
The first port of a task's port range, which its scripts and its agent receive as `VERDIKT_PORT`.
_Avoid_: start port, first port, offset
