/**
 * pi-tmux: tmux extension for pi.
 *
 * Context-aware desktop notifications via notify-send,
 * agent status via pane border titles, and LLM-callable
 * tools for tmux workspace control.
 *
 * Gracefully degrades: if not running inside tmux (or if
 * PI_TMUX_DISABLE=1), the extension is a silent no-op.
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { TmuxClient } from "./tmux.js";
import { wireNotifications } from "./notifications.js";
import { wireStatus } from "./status.js";
import { wireTools } from "./tools.js";

export default function (pi: ExtensionAPI) {
  const exec = (cmd: string, args: string[]) => pi.exec(cmd, args);
  const client = new TmuxClient(exec, process.env);

  if (!client.available) return;

  pi.on("session_start", async (_event, ctx) => {
    if (ctx.hasUI) {
      ctx.ui.setStatus("tmux", "tmux");
    }
  });

  wireNotifications(pi, client, exec);
  wireStatus(pi, client);
  wireTools(pi, client, exec);
}
