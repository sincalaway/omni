# Low-level topology

```text
OMNI terminal create --worktree active --title <task_name> --command "<agent_command>" --json
OMNI terminal wait --terminal <handle> --for tui-idle --timeout-ms 60000 --json
OMNI orchestration dispatch --task <task_id> --to <handle> --inject
```

To give a Task to a terminal or chat Omni did not start:

```text
OMNI orchestration worker-start --task <task_id> --terminal <handle> --json
```
