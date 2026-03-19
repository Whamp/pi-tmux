import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { truncateTail } from "@mariozechner/pi-coding-agent";
import { StringEnum } from "@mariozechner/pi-ai";
import { Type } from "@sinclair/typebox";
import type { TmuxClient, ExecFn } from "./tmux.js";

function result(text: string): { content: { type: "text"; text: string }[]; details: undefined } {
  return { content: [{ type: "text", text }], details: undefined };
}

function error(msg: string) {
  return result(`Error: ${msg}`);
}

export function wireTools(pi: ExtensionAPI, client: TmuxClient, exec: ExecFn): void {
  pi.registerTool({
    name: "tmux_workspace",
    label: "tmux workspace",
    description: [
      "Control tmux sessions, windows, and panes. List the workspace layout, create sessions/windows, split panes, focus panes, send commands, and more.",
      "",
      "Actions:",
      "- list: List all sessions, windows, and panes",
      "- create_session: Create a new detached session (requires session_name)",
      "- create_window: Create a new window (optional cwd)",
      "- split: Split the current pane (direction: right or down, default: right; optional cwd)",
      "- focus: Focus a pane by ID (requires pane_id, e.g. %3)",
      "- identify: Get the current session and window name",
      "- send_text: Send text to a pane as a command (auto-appends Enter; requires pane_id + text)",
      "- send_key: Send a key to a pane without Enter (e.g. C-c, Escape; requires pane_id + text)",
      "- close: Close a pane (requires pane_id)",
    ].join("\n"),
    parameters: Type.Object({
      action: StringEnum([
        "list", "create_session", "create_window", "split", "focus",
        "identify", "send_text", "send_key", "close",
      ] as const),
      pane_id: Type.Optional(Type.String({ description: "Target pane ID (e.g. %3) for focus/send_text/send_key/close" })),
      session_name: Type.Optional(Type.String({ description: "Session name for create_session" })),
      direction: Type.Optional(StringEnum(["right", "down"] as const, { description: "Split direction (default: right)" })),
      text: Type.Optional(Type.String({ description: "Text to send for send_text, or key name for send_key" })),
      cwd: Type.Optional(Type.String({ description: "Working directory for create_window/split" })),
    }),
    async execute(_toolCallId, params) {
      switch (params.action) {
        case "list": {
          const sessions = await client.listSessions();
          const windows = await client.listWindows();
          const panes = await client.listPanes();
          const lines: string[] = [];
          lines.push("Sessions:");
          for (const s of sessions) {
            lines.push(`  ${s.name} (${s.windows} windows${s.attached ? ", attached" : ""})`);
          }
          lines.push("");
          lines.push("Windows:");
          for (const w of windows) {
            lines.push(`  ${w.index}: ${w.name}${w.active ? " *" : ""} (${w.panes} panes)`);
          }
          lines.push("");
          lines.push("Panes:");
          for (const p of panes) {
            lines.push(`  ${p.id} [${p.width}x${p.height}]${p.active ? " *" : ""} ${p.cwd} (${p.title})`);
          }
          const { content: output } = truncateTail(lines.join("\n"), { maxBytes: 50_000, maxLines: 2000 });
          return result(output);
        }

        case "create_session": {
          if (!params.session_name) return error("session_name is required for create_session action");
          const createResult = await client.run(["new-session", "-d", "-s", params.session_name]);
          if (createResult === null) return error(`Failed to create session "${params.session_name}"`);
          return result(`Created session "${params.session_name}"`);
        }

        case "create_window": {
          const args = ["new-window"];
          if (params.cwd) args.push("-c", params.cwd);
          const createResult = await client.run(args);
          if (createResult === null) return error("Failed to create window");
          return result("Created window");
        }

        case "split": {
          const dir = params.direction === "down" ? "v" : "h";
          const newPaneId = await client.splitWindow(dir, params.cwd);
          if (newPaneId === null) return error("Failed to split pane");
          return result(`Split pane, new pane: ${newPaneId}`);
        }

        case "focus": {
          if (!params.pane_id) return error("pane_id is required for focus action");
          const ok = await client.selectPane(params.pane_id);
          if (!ok) return error(`Failed to focus pane ${params.pane_id}`);
          return result(`Focused pane ${params.pane_id}`);
        }

        case "identify": {
          const sessionName = await client.getSessionName();
          const windowName = await client.getWindowName();
          return result(`Session: ${sessionName ?? "unknown"}\nWindow: ${windowName ?? "unknown"}`);
        }

        case "send_text": {
          if (!params.pane_id) return error("pane_id is required for send_text action");
          if (!params.text) return error("text is required for send_text action");
          const ok = await client.sendKeys(params.pane_id, params.text + "\n");
          if (!ok) return error(`Failed to send text to pane ${params.pane_id}`);
          return result(`Sent text to pane ${params.pane_id}`);
        }

        case "send_key": {
          if (!params.pane_id) return error("pane_id is required for send_key action");
          if (!params.text) return error("text (key name) is required for send_key action");
          const ok = await client.sendKeys(params.pane_id, params.text);
          if (!ok) return error(`Failed to send key to pane ${params.pane_id}`);
          return result(`Sent key "${params.text}" to pane ${params.pane_id}`);
        }

        case "close": {
          if (!params.pane_id) return error("pane_id is required for close action");
          const ok = await client.killPane(params.pane_id);
          if (!ok) return error(`Failed to close pane ${params.pane_id}`);
          return result(`Closed pane ${params.pane_id}`);
        }

        default:
          return error(`Unknown action: ${params.action}`);
      }
    },
  });

  pi.registerTool({
    name: "tmux_notify",
    label: "tmux notify",
    description:
      "Send a desktop notification to the user via notify-send. Use when you need to explicitly get the user's attention — e.g. a long task finished, something needs review, or you have a question.",
    parameters: Type.Object({
      title: Type.String({ description: "Notification title" }),
      body: Type.Optional(Type.String({ description: "Notification body text" })),
      urgency: Type.Optional(
        StringEnum(["low", "normal", "critical"] as const, {
          description: "Notification urgency (default: normal)",
        }),
      ),
    }),
    async execute(_toolCallId, params) {
      const args = ["--app-name=pi"];
      if (params.urgency) args.push(`--urgency=${params.urgency}`);
      args.push(params.title);
      if (params.body) args.push(params.body);

      try {
        const execResult = await exec("notify-send", args);
        if (execResult.code !== 0) {
          const stderr = execResult.stderr.trim();
          return error(stderr || `notify-send exited with code ${execResult.code}`);
        }
        return result("Notification sent");
      } catch (err) {
        return error((err as Error).message);
      }
    },
  });
}
