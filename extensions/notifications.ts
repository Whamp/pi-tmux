/**
 * Context-aware notifications via notify-send.
 *
 * Tracks what the agent did each turn and sends a desktop notification
 * when the agent finishes — with context about files changed, errors
 * encountered, or the last assistant message.
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import type { AssistantMessage, Message, TextContent } from "@mariozechner/pi-ai";
import type { ExecFn } from "./tmux.js";
import type { TmuxClient } from "./tmux.js";

export interface TurnStats {
  filesEdited: string[];
  filesWritten: string[];
  bashCommands: number;
  bashErrors: number;
  lastError: string | null;
}

export function freshStats(): TurnStats {
  return {
    filesEdited: [],
    filesWritten: [],
    bashCommands: 0,
    bashErrors: 0,
    lastError: null,
  };
}

/** Minimal shape of a tool_result event for tracking purposes. */
interface ToolResultLike {
  toolName: string;
  input: Record<string, unknown>;
  content: Array<{ type: string; text?: string }>;
  isError: boolean;
}

/** Track a tool result, mutating stats in place. */
export function trackToolResult(stats: TurnStats, event: ToolResultLike): void {
  if (event.toolName === "edit") {
    const path = event.input?.path as string | undefined;
    if (path) stats.filesEdited.push(path);
  } else if (event.toolName === "write") {
    const path = event.input?.path as string | undefined;
    if (path) stats.filesWritten.push(path);
  } else if (event.toolName === "bash") {
    stats.bashCommands++;
    if (event.isError) {
      stats.bashErrors++;
      const errorText = event.content
        .filter((c): c is { type: "text"; text: string } => c.type === "text" && !!c.text)
        .map((c) => c.text)
        .join("\n");
      const firstLine = errorText.split("\n").find((l) => l.trim());
      if (firstLine) {
        stats.lastError =
          firstLine.length > 100 ? firstLine.slice(0, 97) + "..." : firstLine;
      }
    }
  }
}

/** Build a one-line summary from turn stats. */
export function buildSummary(stats: TurnStats): string {
  const parts: string[] = [];

  const totalFiles = new Set([...stats.filesEdited, ...stats.filesWritten]).size;
  if (totalFiles > 0) {
    parts.push(`${totalFiles} file${totalFiles > 1 ? "s" : ""}`);
  }

  if (stats.bashCommands > 0 && stats.bashErrors > 0) {
    parts.push(`${stats.bashErrors} error${stats.bashErrors > 1 ? "s" : ""}`);
  }

  if (parts.length === 0) return "Done";
  return parts.join(", ");
}

/** Extract the last assistant text from messages (truncated to 120 chars). */
export function lastAssistantText(messages: Message[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === "assistant") {
      const textParts = (msg as AssistantMessage).content.filter(
        (c): c is TextContent => c.type === "text",
      );
      if (textParts.length > 0) {
        const text = textParts.map((t) => t.text).join(" ").trim();
        if (text.length > 120) return text.slice(0, 117) + "...";
        return text;
      }
    }
  }
  return null;
}

/** Send a desktop notification via notify-send. */
export async function sendNotification(
  exec: ExecFn,
  title: string,
  body: string,
  sessionName: string,
  windowName: string,
): Promise<void> {
  try {
    await exec("notify-send", [
      "--app-name=pi",
      title,
      `[${sessionName}/${windowName}] ${body}`,
    ]);
  } catch {
    // Silently ignore — notify-send may not be available
  }
}

/** Wire notification hooks into the pi extension lifecycle. */
export function wireNotifications(
  pi: ExtensionAPI,
  client: TmuxClient,
  exec: ExecFn,
): void {
  let turnStats = freshStats();

  pi.on("agent_start", async () => {
    turnStats = freshStats();
  });

  pi.on("tool_result", async (event) => {
    trackToolResult(turnStats, event as any);
  });

  pi.on("agent_end", async (event) => {
    const sessionName = (await client.getSessionName()) ?? "tmux";
    const windowName = (await client.getWindowName()) ?? "pane";

    const summary = buildSummary(turnStats);
    const assistantText = lastAssistantText(event.messages as Message[]);

    let body: string;
    if (turnStats.lastError) {
      body = `Error: ${turnStats.lastError}`;
    } else if (assistantText) {
      body = assistantText;
    } else {
      body = summary;
    }

    await sendNotification(exec, "pi", body, sessionName, windowName);
  });
}
