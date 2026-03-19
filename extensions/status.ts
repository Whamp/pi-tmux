/**
 * Pane title status for tmux.
 *
 * Displays agent state in the tmux pane border title:
 * model name, running/idle state, and token usage.
 *
 * Format: "pi: sonnet-4 | Running | 45k/200k"
 */

import type { ExtensionAPI, ContextUsage } from "@mariozechner/pi-coding-agent";
import type { TmuxClient } from "./tmux.js";

/** Format a model name for the pane title (short, readable). */
export function shortModelName(model: { id: string; provider: string }): string {
  const id = model.id;

  // Strip date suffixes like -20250514, -2024-08-06, or -05-20
  const stripped = id
    .replace(/-\d{4,}(-\d{2}(-\d{2})?)?$/, "")
    .replace(/-\d{2}-\d{2}$/, "");

  // For Anthropic models, drop the "claude-" prefix
  if (model.provider === "anthropic") {
    return stripped.replace(/^claude-/, "");
  }

  return stripped;
}

/** Format token count: 1234 -> "1.2k", 123456 -> "123k" */
export function formatTokens(n: number | null): string {
  if (n === null) return "?";
  if (n < 1000) return String(n);
  if (n < 10_000) return (n / 1000).toFixed(1) + "k";
  return Math.round(n / 1000) + "k";
}

/** Build the pane title string. */
export function buildTitle(
  model: string,
  state: string,
  tokens?: string | null,
): string {
  let title = `pi: ${model} | ${state}`;
  if (tokens) title += ` | ${tokens}`;
  return title;
}

/** Set the pane title to the formatted status. */
export async function updateStatus(
  client: TmuxClient,
  model: string,
  state: string,
  tokens?: string | null,
): Promise<void> {
  const title = buildTitle(model, state, tokens);
  await client.setPaneTitle(title);
}

/** Clear the pane title. */
export async function clearStatus(client: TmuxClient): Promise<void> {
  await client.setPaneTitle("");
}

/** Wire status hooks into the pi extension lifecycle. */
export function wireStatus(pi: ExtensionAPI, client: TmuxClient): void {
  let currentModel = "";
  let currentTokens: string | null = null;
  let currentState = "Idle";

  function tokenLabel(usage: ContextUsage | undefined): string | null {
    if (!usage || usage.tokens === null) return null;
    return `${formatTokens(usage.tokens)}/${formatTokens(usage.contextWindow)}`;
  }

  pi.on("session_start", async (_event, ctx) => {
    if (!client.available) return;
    if (ctx.model) {
      currentModel = shortModelName(ctx.model);
    }
    currentState = "Idle";
    await updateStatus(client, currentModel, currentState);
  });

  pi.on("model_select", async (event) => {
    if (!client.available) return;
    currentModel = shortModelName(event.model);
    await updateStatus(client, currentModel, currentState, currentTokens);
  });

  pi.on("agent_start", async () => {
    if (!client.available) return;
    currentState = "Running";
    await updateStatus(client, currentModel, currentState, currentTokens);
  });

  pi.on("agent_end", async (_event, ctx) => {
    if (!client.available) return;
    currentState = "Idle";
    currentTokens = tokenLabel(ctx.getContextUsage());
    await updateStatus(client, currentModel, currentState, currentTokens);
  });

  pi.on("turn_end", async (_event, ctx) => {
    if (!client.available) return;
    currentTokens = tokenLabel(ctx.getContextUsage());
    await updateStatus(client, currentModel, currentState, currentTokens);
  });

  pi.on("session_shutdown", async () => {
    if (!client.available) return;
    await clearStatus(client);
  });
}
