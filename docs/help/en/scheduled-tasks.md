# Scheduled tasks

A scheduled task runs a prompt with OpenCode at the time you choose, for example a Monday release.

![A weekly task in the list of scheduled tasks](../images/en/scheduled-tasks.png)

## Walkthrough: schedule the Monday release

1. Open **Scheduled tasks**, then click **New task**.
2. Name it `Monday release`. In the prompt, write what the agent must do, step by step, for example: list the feature flags to turn on, then wait for your go.
3. Choose where it runs: the repository, or a project worktree.
4. Choose **Monday** at **12:00**. For a single run, choose **Once** and a date in the future.
5. Choose the model and the effort, then save.

A scheduled run cannot ask you anything. Without **Auto-approve tool permissions**, the agent stops at the first command that needs your approval. Only turn it on for prompts you trust.

## Follow the runs

Each task shows its next run and its last run: **Running**, **Succeeded**, **Failed**, **Missed**, **Interrupted** or **Stopped**. Click **Log** to read what the agent did, **Run now** to start it at once, and **Pause** to stop the schedule. After **Run now**, the log opens when the run ends. A log that is open follows the run.

devaim pauses a task that runs once when its date comes. To run it again, click **Edit** and give it a new date.

## When devaim is closed

Tasks run while devaim is open. A run missed while it was closed shows as **Missed**. Click **Run now** if it still makes sense.

## When a run stops early

- Quitting devaim stops a running task and every program it started. Its last run shows as **Stopped**, its log ends with the reason, and a notification behind the bell reminds you to run it again.
- Deleting the project that a task runs in, or the folder that holds the project, stops the run the same way, without a notification.
- Deleting a task that runs stops its run too, with every program it started. The task leaves the list at once, and its log closes.
- If devaim ends unexpectedly during a run, after a crash or a force quit, it can no longer follow the run: the run shows as **Interrupted** the next time devaim opens.
