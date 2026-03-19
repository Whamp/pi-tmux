# pi-tmux

A [pi](https://github.com/nicholasgasior/pi-coding-agent) extension for tmux — context-aware desktop notifications, pane border status, and LLM-callable workspace tools via the tmux CLI.

## Features

- **Notifications** — Desktop notifications via `notify-send` when the agent finishes a turn, with context about files changed, errors, or the last assistant message.
- **Pane title status** — Agent model, state (Running/Idle), and token usage displayed in the tmux pane border title (e.g. `pi: sonnet-4 | Running | 45k/200k`).
- **Workspace tools** — LLM tools (`tmux_workspace`, `tmux_notify`) to list/create/split/focus/close panes, send commands, and trigger desktop notifications.

## Prerequisites

Add pane border status to your tmux config:

```bash
# ~/.config/tmux/tmux.conf (or ~/.tmux.conf)
set -g pane-border-status top
```

Then reload:

```bash
tmux source-file ~/.config/tmux/tmux.conf
```

Without this setting, the extension still works (notifications and tools function normally) but you won't see the agent status in the pane border.

## Install

```bash
pi install pi-tmux
```

## Development

Load the extension directly from the project directory:

```bash
pi -e ~/projects/pi-tmux/extensions
```

Use `/reload` in pi to hot-reload after making changes.

Run tests:

```bash
cd ~/projects/pi-tmux && npx vitest run
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| `TMUX` | Set automatically by tmux. The extension activates only when this is present. |
| `TMUX_PANE` | Set automatically by tmux. Used to target the current pane for status updates. |
| `PI_TMUX_DISABLE=1` | Force-disable the extension even when inside tmux. |
| `PI_TMUX_VERBOSE=1` | Enable debug logging to stderr. |

## Tools

### `tmux_workspace`

Control tmux sessions, windows, and panes.

| Action | Description |
|--------|-------------|
| `list` | List all sessions, windows, and panes |
| `create_session` | Create a new detached session |
| `create_window` | Create a new window |
| `split` | Split the current pane (right or down) |
| `focus` | Focus a pane by ID |
| `identify` | Get current session and window name |
| `send_text` | Send text to a pane (auto-appends Enter) |
| `send_key` | Send a key to a pane (e.g. `C-c`, `Escape`) |
| `close` | Close a pane |

### `tmux_notify`

Send a desktop notification with title, body, and urgency level.

## Graceful Degradation

When not running inside tmux (no `$TMUX` env var) or when `PI_TMUX_DISABLE=1` is set, the extension silently does nothing — no errors, no hooks registered.
