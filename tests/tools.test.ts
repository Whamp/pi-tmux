import { describe, it, expect, vi, beforeEach } from "vitest";
import type { TmuxClient, ExecFn } from "../extensions/tmux.js";
import { wireTools } from "../extensions/tools.js";

// ─── Test helpers ───────────────────────────────────────────────────

interface RegisteredTool {
  name: string;
  description: string;
  parameters: any;
  execute: (toolCallId: string, params: any, signal?: any, onUpdate?: any, ctx?: any) => Promise<any>;
}

function createFakeClient() {
  return {
    listSessions: vi.fn().mockResolvedValue([
      { name: "main", windows: 2, attached: true },
      { name: "work", windows: 1, attached: false },
    ]),
    listWindows: vi.fn().mockResolvedValue([
      { index: 0, name: "editor", active: true, panes: 2 },
    ]),
    listPanes: vi.fn().mockResolvedValue([
      { id: "%0", index: 0, active: true, width: 120, height: 40, cwd: "/home/will", title: "bash" },
      { id: "%1", index: 1, active: false, width: 60, height: 40, cwd: "/tmp", title: "node" },
    ]),
    run: vi.fn().mockResolvedValue(""),
    splitWindow: vi.fn().mockResolvedValue("%5"),
    sendKeys: vi.fn().mockResolvedValue(true),
    selectPane: vi.fn().mockResolvedValue(true),
    killPane: vi.fn().mockResolvedValue(true),
    getSessionName: vi.fn().mockResolvedValue("main"),
    getWindowName: vi.fn().mockResolvedValue("editor"),
  } as unknown as TmuxClient & Record<string, ReturnType<typeof vi.fn>>;
}

function createFakePi() {
  const tools = new Map<string, RegisteredTool>();
  return {
    registerTool: vi.fn((tool: RegisteredTool) => {
      tools.set(tool.name, tool);
    }),
    tools,
  };
}

function createFakeExec(): ExecFn & ReturnType<typeof vi.fn> {
  return vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 0 }) as any;
}

function setup() {
  const client = createFakeClient();
  const pi = createFakePi();
  const exec = createFakeExec();
  wireTools(pi as any, client as any, exec);
  const tool = pi.tools.get("tmux_workspace")!;
  const notifyTool = pi.tools.get("tmux_notify")!;
  return { client, pi, exec, tool, notifyTool };
}

async function execute(tool: RegisteredTool, params: Record<string, any>): Promise<any> {
  return tool.execute("test-id", params, undefined, undefined, undefined);
}

// ─── Registration ───────────────────────────────────────────────────

describe("wireTools registration", () => {
  it("registers tmux_workspace tool", () => {
    const { pi } = setup();
    expect(pi.registerTool).toHaveBeenCalled();
    expect(pi.tools.has("tmux_workspace")).toBe(true);
  });

  it("tool has description explaining all actions", () => {
    const { tool } = setup();
    expect(tool.description).toContain("list");
    expect(tool.description).toContain("create_session");
    expect(tool.description).toContain("send_text");
    expect(tool.description).toContain("send_key");
  });
});

// ─── Cycle 1: list action ───────────────────────────────────────────

describe("tmux_workspace: list", () => {
  it("calls listSessions, listWindows, listPanes and returns formatted output", async () => {
    const { client, tool } = setup();

    const result = await execute(tool, { action: "list" });

    expect(client.listSessions).toHaveBeenCalled();
    expect(client.listWindows).toHaveBeenCalled();
    expect(client.listPanes).toHaveBeenCalled();
    expect(result.content[0].text).toContain("main");
    expect(result.content[0].text).toContain("work");
    expect(result.content[0].text).toContain("%0");
    expect(result.content[0].text).toContain("%1");
  });
});

// ─── Cycle 2: create actions ────────────────────────────────────────

describe("tmux_workspace: create_session", () => {
  it("calls client.run with new-session args", async () => {
    const { client, tool } = setup();

    const result = await execute(tool, { action: "create_session", session_name: "dev" });

    expect(client.run).toHaveBeenCalledWith(["new-session", "-d", "-s", "dev"]);
    expect(result.content[0].text).toContain("Created session");
  });

  it("returns error when session_name is missing", async () => {
    const { tool } = setup();

    const result = await execute(tool, { action: "create_session" });

    expect(result.content[0].text).toContain("session_name");
    expect(result.content[0].text).toMatch(/required|error/i);
  });

  it("returns error when tmux create_session fails", async () => {
    const { client, tool } = setup();
    client.run.mockResolvedValueOnce(null);

    const result = await execute(tool, { action: "create_session", session_name: "dev" });

    expect(result.content[0].text).toContain("Error");
    expect(result.content[0].text).toContain("Failed to create session");
  });
});

describe("tmux_workspace: create_window", () => {
  it("calls client.run with new-window args", async () => {
    const { client, tool } = setup();

    const result = await execute(tool, { action: "create_window" });

    expect(client.run).toHaveBeenCalledWith(["new-window"]);
    expect(result.content[0].text).toContain("Created window");
  });

  it("passes cwd when provided", async () => {
    const { client, tool } = setup();

    await execute(tool, { action: "create_window", cwd: "/tmp/work" });

    expect(client.run).toHaveBeenCalledWith(["new-window", "-c", "/tmp/work"]);
  });

  it("returns error when tmux create_window fails", async () => {
    const { client, tool } = setup();
    client.run.mockResolvedValueOnce(null);

    const result = await execute(tool, { action: "create_window" });

    expect(result.content[0].text).toContain("Error");
    expect(result.content[0].text).toContain("Failed to create window");
  });
});

// ─── Cycle 3: split action ──────────────────────────────────────────

describe("tmux_workspace: split", () => {
  it("calls client.splitWindow('h') for direction 'right'", async () => {
    const { client, tool } = setup();

    const result = await execute(tool, { action: "split", direction: "right" });

    expect(client.splitWindow).toHaveBeenCalledWith("h", undefined);
    expect(result.content[0].text).toContain("%5");
  });

  it("calls client.splitWindow('v') for direction 'down'", async () => {
    const { client, tool } = setup();

    await execute(tool, { action: "split", direction: "down" });

    expect(client.splitWindow).toHaveBeenCalledWith("v", undefined);
  });

  it("defaults to 'right' when no direction given", async () => {
    const { client, tool } = setup();

    await execute(tool, { action: "split" });

    expect(client.splitWindow).toHaveBeenCalledWith("h", undefined);
  });

  it("passes cwd to splitWindow", async () => {
    const { client, tool } = setup();

    await execute(tool, { action: "split", direction: "right", cwd: "/tmp" });

    expect(client.splitWindow).toHaveBeenCalledWith("h", "/tmp");
  });
});

// ─── Cycle 4: focus + identify ──────────────────────────────────────

describe("tmux_workspace: focus", () => {
  it("calls client.selectPane with pane_id", async () => {
    const { client, tool } = setup();

    const result = await execute(tool, { action: "focus", pane_id: "%3" });

    expect(client.selectPane).toHaveBeenCalledWith("%3");
    expect(result.content[0].text).toContain("Focused");
  });

  it("returns error when pane_id is missing", async () => {
    const { tool } = setup();

    const result = await execute(tool, { action: "focus" });

    expect(result.content[0].text).toContain("pane_id");
    expect(result.content[0].text).toMatch(/required|error/i);
  });
});

describe("tmux_workspace: identify", () => {
  it("calls getSessionName and getWindowName and returns context", async () => {
    const { client, tool } = setup();

    const result = await execute(tool, { action: "identify" });

    expect(client.getSessionName).toHaveBeenCalled();
    expect(client.getWindowName).toHaveBeenCalled();
    expect(result.content[0].text).toContain("main");
    expect(result.content[0].text).toContain("editor");
  });
});

// ─── Cycle 5: send_text + send_key ──────────────────────────────────

describe("tmux_workspace: send_text", () => {
  it("calls client.sendKeys with text + Enter", async () => {
    const { client, tool } = setup();

    const result = await execute(tool, { action: "send_text", pane_id: "%3", text: "ls -la" });

    expect(client.sendKeys).toHaveBeenCalledWith("%3", "ls -la\n");
    expect(result.content[0].text).toContain("Sent");
  });

  it("returns error when pane_id is missing", async () => {
    const { tool } = setup();

    const result = await execute(tool, { action: "send_text", text: "ls" });

    expect(result.content[0].text).toContain("pane_id");
    expect(result.content[0].text).toMatch(/required|error/i);
  });

  it("returns error when text is missing", async () => {
    const { tool } = setup();

    const result = await execute(tool, { action: "send_text", pane_id: "%3" });

    expect(result.content[0].text).toContain("text");
    expect(result.content[0].text).toMatch(/required|error/i);
  });
});

describe("tmux_workspace: send_key", () => {
  it("calls client.sendKeys with key name (no Enter)", async () => {
    const { client, tool } = setup();

    const result = await execute(tool, { action: "send_key", pane_id: "%3", text: "C-c" });

    expect(client.sendKeys).toHaveBeenCalledWith("%3", "C-c");
    expect(result.content[0].text).toContain("Sent");
  });

  it("returns error when pane_id is missing", async () => {
    const { tool } = setup();

    const result = await execute(tool, { action: "send_key", text: "C-c" });

    expect(result.content[0].text).toContain("pane_id");
    expect(result.content[0].text).toMatch(/required|error/i);
  });

  it("returns error when text is missing", async () => {
    const { tool } = setup();

    const result = await execute(tool, { action: "send_key", pane_id: "%3" });

    expect(result.content[0].text).toContain("text");
    expect(result.content[0].text).toMatch(/required|error/i);
  });
});

// ─── Cycle 6: close ────────────────────────────────────────────────

describe("tmux_workspace: close", () => {
  it("calls client.killPane with pane_id", async () => {
    const { client, tool } = setup();

    const result = await execute(tool, { action: "close", pane_id: "%3" });

    expect(client.killPane).toHaveBeenCalledWith("%3");
    expect(result.content[0].text).toContain("Closed");
  });

  it("returns error when pane_id is missing", async () => {
    const { tool } = setup();

    const result = await execute(tool, { action: "close" });

    expect(result.content[0].text).toContain("pane_id");
    expect(result.content[0].text).toMatch(/required|error/i);
  });
});

// ─── Unknown action ────────────────────────────────────────────────

describe("tmux_workspace: unknown action", () => {
  it("returns error for unknown action", async () => {
    const { tool } = setup();

    const result = await execute(tool, { action: "bogus" });

    expect(result.content[0].text).toContain("Unknown action");
  });
});

// ─── tmux_notify registration ───────────────────────────────────────

describe("tmux_notify registration", () => {
  it("registers tmux_notify tool", () => {
    const { pi } = setup();
    expect(pi.tools.has("tmux_notify")).toBe(true);
  });

  it("has a description mentioning notify-send", () => {
    const { notifyTool } = setup();
    expect(notifyTool.description).toContain("notification");
  });
});

// ─── Cycle 1: Basic notification (title + body) ────────────────────

describe("tmux_notify: basic notification", () => {
  it("calls notify-send with title and body", async () => {
    const { exec, notifyTool } = setup();

    const result = await execute(notifyTool, { title: "Build done", body: "All tests passed" });

    expect(exec).toHaveBeenCalledWith("notify-send", [
      "--app-name=pi",
      "Build done",
      "All tests passed",
    ]);
    expect(result.content[0].text).toBe("Notification sent");
  });
});

// ─── Cycle 2: Optional body ────────────────────────────────────────

describe("tmux_notify: optional body", () => {
  it("calls notify-send with title only when body is omitted", async () => {
    const { exec, notifyTool } = setup();

    const result = await execute(notifyTool, { title: "Done" });

    expect(exec).toHaveBeenCalledWith("notify-send", [
      "--app-name=pi",
      "Done",
    ]);
    expect(result.content[0].text).toBe("Notification sent");
  });
});

// ─── Cycle 3: Urgency mapping ──────────────────────────────────────

describe("tmux_notify: urgency", () => {
  it("passes --urgency=low when urgency is 'low'", async () => {
    const { exec, notifyTool } = setup();

    await execute(notifyTool, { title: "FYI", urgency: "low" });

    expect(exec).toHaveBeenCalledWith("notify-send", [
      "--app-name=pi",
      "--urgency=low",
      "FYI",
    ]);
  });

  it("passes --urgency=critical when urgency is 'critical'", async () => {
    const { exec, notifyTool } = setup();

    await execute(notifyTool, { title: "Alert", body: "Disk full", urgency: "critical" });

    expect(exec).toHaveBeenCalledWith("notify-send", [
      "--app-name=pi",
      "--urgency=critical",
      "Alert",
      "Disk full",
    ]);
  });

  it("passes --urgency=normal when urgency is 'normal'", async () => {
    const { exec, notifyTool } = setup();

    await execute(notifyTool, { title: "Info", urgency: "normal" });

    expect(exec).toHaveBeenCalledWith("notify-send", [
      "--app-name=pi",
      "--urgency=normal",
      "Info",
    ]);
  });
});

// ─── Error handling ────────────────────────────────────────────────

describe("tmux_notify: error handling", () => {
  it("returns error message when exec fails", async () => {
    const { exec, notifyTool } = setup();
    (exec as any).mockRejectedValueOnce(new Error("notify-send not found"));

    const result = await execute(notifyTool, { title: "Test" });

    expect(result.content[0].text).toContain("Error");
    expect(result.content[0].text).toContain("notify-send not found");
  });

  it("returns error when notify-send exits non-zero", async () => {
    const { exec, notifyTool } = setup();
    (exec as any).mockResolvedValueOnce({ stdout: "", stderr: "cannot open display", code: 1 });

    const result = await execute(notifyTool, { title: "Test" });

    expect(result.content[0].text).toContain("Error");
    expect(result.content[0].text).toContain("cannot open display");
  });
});
