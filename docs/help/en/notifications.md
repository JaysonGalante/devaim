# Notifications

devaim tells you when work ends or fails, so you can do something else while the agents work.

![The list of notifications behind the bell](../images/en/notifications.png)

## Walkthrough: follow a long investigation

1. Create a bug investigation, then switch to another app.
2. When the agent marks the investigation as done, a system notification appears: **Investigation done**.
3. Click the notification. devaim comes to the front and opens the project.
4. Later, click the bell next to **Projects** to find the notifications you missed.

## What devaim notifies

| Notification       | When                                                                              |
| ------------------ | --------------------------------------------------------------------------------- |
| Scheduled tasks    | A scheduled run succeeds or is missed.                                            |
| Investigation done | The agent marks a bug investigation as done.                                      |
| Agent finished     | The agent of a project waits for you, while devaim is not in front.               |
| Errors             | A setup, a scheduled run or an agent fails, or a run stops because devaim closed. |
| New release        | The automatic check finds a new version of devaim.                                |

## Where notifications appear

- **System notification**: only when the devaim window is not in front. Click it to open the project, the scheduled tasks or **Settings → About**.
- **Bell**: next to **Projects**, with the number of notifications you have not read. It keeps the last 100. New notifications stay marked as unread until you close the list. Click one to open what it is about, or **Clear** to empty the list.

## Choose your notifications

1. Open **Settings → Notifications**.
2. Turn off the kinds you do not want. devaim stops showing them, in the system and behind the bell.

## Good to know

- The first time, macOS asks if devaim can send notifications. If you refused, allow it in **System Settings → Notifications → devaim**.
- **Agent finished** does not notify while you are in devaim. The number on the **Overview** button tells you instead.
- The reviews and the subagents of a project do not notify: only its main agent does.
