import { describe, it, expect, vi } from "vitest";
import { TmuxClient, ExecFn } from "../extensions/tmux.js";

function fakeExec(
  result: { stdout?: string; stderr?: string; code?: number } = {},
): { exec: ExecFn; calls: Array<{ cmd: string; args: string[] }> } {
  const calls: Array<{ cmd: string; args: string[] }> = [];
  const exec: ExecFn = async (cmd, args) => {
    calls.push({ cmd, args });
    return {
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      code: result.code ?? 0,
    };
  };
  return { exec, calls };
}

// ─── Cycle 1: Availability detection ────────────────────────────────

describe("TmuxClient.available", () => {
  it("returns false when TMUX is unset", () => {
    const { exec } = fakeExec();
    const client = new TmuxClient(exec, {});
    expect(client.available).toBe(false);
  });

  it("returns false when PI_TMUX_DISABLE=1", () => {
    const { exec } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
      PI_TMUX_DISABLE: "1",
    });
    expect(client.available).toBe(false);
  });

  it("returns true when TMUX is set and not disabled", () => {
    const { exec } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });
    expect(client.available).toBe(true);
  });

  it("returns false when TMUX is empty string", () => {
    const { exec } = fakeExec();
    const client = new TmuxClient(exec, { TMUX: "" });
    expect(client.available).toBe(false);
  });
});

// ─── Cycle 2: run() method ──────────────────────────────────────────

describe("TmuxClient.run()", () => {
  it("calls exec with 'tmux' and the given args", async () => {
    const { exec, calls } = fakeExec({ stdout: "session1\nsession2\n" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.run(["list-sessions"]);

    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe("tmux");
    expect(calls[0].args).toEqual(["list-sessions"]);
    expect(result).toBe("session1\nsession2\n");
  });

  it("returns null when exec fails (code !== 0)", async () => {
    const { exec } = fakeExec({ code: 1, stderr: "no server running" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.run(["list-sessions"]);
    expect(result).toBeNull();
  });

  it("returns null when exec throws", async () => {
    const exec: ExecFn = async () => {
      throw new Error("ENOENT");
    };
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.run(["list-sessions"]);
    expect(result).toBeNull();
  });
});

// ─── Cycle 3: setPaneTitle ──────────────────────────────────────────

describe("TmuxClient.setPaneTitle()", () => {
  it("calls tmux select-pane -t <paneId> -T <title>", async () => {
    const { exec, calls } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
      TMUX_PANE: "%3",
    });

    const result = await client.setPaneTitle("hello");

    expect(result).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toEqual(["select-pane", "-t", "%3", "-T", "hello"]);
  });

  it("returns false when no TMUX_PANE is set", async () => {
    const { exec, calls } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.setPaneTitle("hello");

    expect(result).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("returns false when exec fails", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
      TMUX_PANE: "%3",
    });

    const result = await client.setPaneTitle("hello");
    expect(result).toBe(false);
  });
});

// ─── Cycle 4: List operations ───────────────────────────────────────

describe("TmuxClient.listSessions()", () => {
  it("parses format output into SessionInfo[]", async () => {
    const stdout = "main\t3\t1\nwork\t2\t0\n";
    const { exec, calls } = fakeExec({ stdout });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const sessions = await client.listSessions();

    expect(calls[0].args[0]).toBe("list-sessions");
    expect(calls[0].args).toContain("-F");
    expect(sessions).toEqual([
      { name: "main", windows: 3, attached: true },
      { name: "work", windows: 2, attached: false },
    ]);
  });

  it("returns empty array on failure", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const sessions = await client.listSessions();
    expect(sessions).toEqual([]);
  });

  it("returns empty array on empty output", async () => {
    const { exec } = fakeExec({ stdout: "" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const sessions = await client.listSessions();
    expect(sessions).toEqual([]);
  });
});

describe("TmuxClient.listWindows()", () => {
  it("parses format output into WindowInfo[]", async () => {
    const stdout = "0\teditor\t1\t2\n1\tshell\t0\t1\n";
    const { exec, calls } = fakeExec({ stdout });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const windows = await client.listWindows();

    expect(calls[0].args[0]).toBe("list-windows");
    expect(calls[0].args).toContain("-a");
    expect(calls[0].args).toContain("-F");
    expect(windows).toEqual([
      { index: 0, name: "editor", active: true, panes: 2 },
      { index: 1, name: "shell", active: false, panes: 1 },
    ]);
  });

  it("passes session target when provided", async () => {
    const { exec, calls } = fakeExec({ stdout: "" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    await client.listWindows("work");

    expect(calls[0].args).not.toContain("-a");
    expect(calls[0].args).toContain("-t");
    expect(calls[0].args).toContain("work");
  });

  it("returns empty array on failure", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const windows = await client.listWindows();
    expect(windows).toEqual([]);
  });
});

describe("TmuxClient.listPanes()", () => {
  it("parses format output into PaneInfo[]", async () => {
    const stdout =
      "%0\t0\t1\t120\t40\t/home/will\tpane-title\n%1\t1\t0\t60\t40\t/tmp\tother\n";
    const { exec, calls } = fakeExec({ stdout });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const panes = await client.listPanes();

    expect(calls[0].args[0]).toBe("list-panes");
    expect(calls[0].args).toContain("-a");
    expect(calls[0].args).toContain("-F");
    expect(panes).toEqual([
      {
        id: "%0",
        index: 0,
        active: true,
        width: 120,
        height: 40,
        cwd: "/home/will",
        title: "pane-title",
      },
      {
        id: "%1",
        index: 1,
        active: false,
        width: 60,
        height: 40,
        cwd: "/tmp",
        title: "other",
      },
    ]);
  });

  it("passes target when provided", async () => {
    const { exec, calls } = fakeExec({ stdout: "" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    await client.listPanes("main:0");

    expect(calls[0].args).not.toContain("-a");
    expect(calls[0].args).toContain("-t");
    expect(calls[0].args).toContain("main:0");
  });

  it("returns empty array on failure", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const panes = await client.listPanes();
    expect(panes).toEqual([]);
  });
});

// ─── Cycle 5: Pane operations ───────────────────────────────────────

describe("TmuxClient.splitWindow()", () => {
  it("calls tmux split-window -h and returns new pane id", async () => {
    const { exec, calls } = fakeExec({ stdout: "%5\n" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.splitWindow("h");

    expect(calls[0].args).toContain("split-window");
    expect(calls[0].args).toContain("-h");
    expect(calls[0].args).toContain("-P");
    expect(calls[0].args).toContain("-F");
    expect(result).toBe("%5");
  });

  it("calls tmux split-window -v for vertical", async () => {
    const { exec, calls } = fakeExec({ stdout: "%6\n" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.splitWindow("v");

    expect(calls[0].args).toContain("-v");
    expect(result).toBe("%6");
  });

  it("passes cwd when provided", async () => {
    const { exec, calls } = fakeExec({ stdout: "%7\n" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    await client.splitWindow("h", "/tmp/work");

    expect(calls[0].args).toContain("-c");
    expect(calls[0].args).toContain("/tmp/work");
  });

  it("returns null on failure", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.splitWindow("h");
    expect(result).toBeNull();
  });
});

describe("TmuxClient.sendKeys()", () => {
  it("calls tmux send-keys -t <paneId> <text> Enter", async () => {
    const { exec, calls } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.sendKeys("%3", "ls -la");

    expect(result).toBe(true);
    expect(calls[0].args).toEqual(["send-keys", "-t", "%3", "ls -la"]);
  });

  it("returns false on failure", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.sendKeys("%3", "ls");
    expect(result).toBe(false);
  });
});

describe("TmuxClient.selectPane()", () => {
  it("calls tmux select-pane -t <paneId>", async () => {
    const { exec, calls } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.selectPane("%3");

    expect(result).toBe(true);
    expect(calls[0].args).toEqual(["select-pane", "-t", "%3"]);
  });

  it("returns false on failure", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.selectPane("%3");
    expect(result).toBe(false);
  });
});

describe("TmuxClient.killPane()", () => {
  it("calls tmux kill-pane -t <paneId>", async () => {
    const { exec, calls } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.killPane("%3");

    expect(result).toBe(true);
    expect(calls[0].args).toEqual(["kill-pane", "-t", "%3"]);
  });

  it("returns false on failure", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.killPane("%3");
    expect(result).toBe(false);
  });
});

// ─── Cycle 6: Context helpers ───────────────────────────────────────

describe("TmuxClient.getSessionName()", () => {
  it("calls tmux display-message -p '#S'", async () => {
    const { exec, calls } = fakeExec({ stdout: "main\n" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.getSessionName();

    expect(result).toBe("main");
    expect(calls[0].args).toEqual(["display-message", "-p", "#S"]);
  });

  it("returns null on failure", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.getSessionName();
    expect(result).toBeNull();
  });
});

describe("TmuxClient.getWindowName()", () => {
  it("calls tmux display-message -p '#W'", async () => {
    const { exec, calls } = fakeExec({ stdout: "editor\n" });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.getWindowName();

    expect(result).toBe("editor");
    expect(calls[0].args).toEqual(["display-message", "-p", "#W"]);
  });

  it("returns null on failure", async () => {
    const { exec } = fakeExec({ code: 1 });
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
    });

    const result = await client.getWindowName();
    expect(result).toBeNull();
  });
});
