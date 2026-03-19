import { describe, it, expect } from "vitest";
import type { ExecFn } from "../extensions/tmux.js";
import {
  freshStats,
  trackToolResult,
  buildSummary,
  lastAssistantText,
  sendNotification,
  type TurnStats,
} from "../extensions/notifications.js";

// ─── Cycle 1: Turn stats tracking ──────────────────────────────────

describe("freshStats()", () => {
  it("returns zeroed stats", () => {
    const stats = freshStats();
    expect(stats).toEqual({
      filesEdited: [],
      filesWritten: [],
      bashCommands: 0,
      bashErrors: 0,
      lastError: null,
    });
  });
});

describe("trackToolResult()", () => {
  it("adds path to filesEdited for edit tool", () => {
    const stats = freshStats();
    trackToolResult(stats, {
      toolName: "edit",
      input: { path: "/home/will/foo.ts" },
      content: [],
      isError: false,
    });
    expect(stats.filesEdited).toEqual(["/home/will/foo.ts"]);
  });

  it("adds path to filesWritten for write tool", () => {
    const stats = freshStats();
    trackToolResult(stats, {
      toolName: "write",
      input: { path: "/home/will/bar.ts" },
      content: [],
      isError: false,
    });
    expect(stats.filesWritten).toEqual(["/home/will/bar.ts"]);
  });

  it("increments bashCommands for bash tool", () => {
    const stats = freshStats();
    trackToolResult(stats, {
      toolName: "bash",
      input: { command: "ls" },
      content: [{ type: "text", text: "file1\nfile2" }],
      isError: false,
    });
    expect(stats.bashCommands).toBe(1);
    expect(stats.bashErrors).toBe(0);
  });

  it("increments bashErrors and captures lastError on bash error", () => {
    const stats = freshStats();
    trackToolResult(stats, {
      toolName: "bash",
      input: { command: "false" },
      content: [{ type: "text", text: "command not found: foo" }],
      isError: true,
    });
    expect(stats.bashCommands).toBe(1);
    expect(stats.bashErrors).toBe(1);
    expect(stats.lastError).toBe("command not found: foo");
  });

  it("truncates lastError at 100 chars", () => {
    const stats = freshStats();
    const longError = "x".repeat(200);
    trackToolResult(stats, {
      toolName: "bash",
      input: { command: "bad" },
      content: [{ type: "text", text: longError }],
      isError: true,
    });
    expect(stats.lastError).toBe("x".repeat(97) + "...");
  });

  it("captures first meaningful line from multi-line error", () => {
    const stats = freshStats();
    trackToolResult(stats, {
      toolName: "bash",
      input: { command: "make" },
      content: [{ type: "text", text: "\n\nerror: missing semicolon\n  at line 42" }],
      isError: true,
    });
    expect(stats.lastError).toBe("error: missing semicolon");
  });

  it("ignores unknown tools", () => {
    const stats = freshStats();
    trackToolResult(stats, {
      toolName: "read",
      input: { path: "/tmp/x" },
      content: [],
      isError: false,
    });
    expect(stats).toEqual(freshStats());
  });
});

// ─── Cycle 2: Summary building ─────────────────────────────────────

describe("buildSummary()", () => {
  it('returns "Done" for empty stats', () => {
    expect(buildSummary(freshStats())).toBe("Done");
  });

  it("includes file count for edited files", () => {
    const stats = freshStats();
    stats.filesEdited = ["a.ts", "b.ts", "c.ts"];
    expect(buildSummary(stats)).toBe("3 files");
  });

  it("includes file count for written files", () => {
    const stats = freshStats();
    stats.filesWritten = ["a.ts"];
    expect(buildSummary(stats)).toBe("1 file");
  });

  it("deduplicates across edited and written", () => {
    const stats = freshStats();
    stats.filesEdited = ["a.ts", "b.ts"];
    stats.filesWritten = ["b.ts", "c.ts"];
    expect(buildSummary(stats)).toBe("3 files");
  });

  it("includes error count", () => {
    const stats = freshStats();
    stats.bashCommands = 3;
    stats.bashErrors = 2;
    expect(buildSummary(stats)).toBe("2 errors");
  });

  it("combines files and errors", () => {
    const stats = freshStats();
    stats.filesEdited = ["a.ts", "b.ts", "c.ts"];
    stats.bashCommands = 5;
    stats.bashErrors = 2;
    expect(buildSummary(stats)).toBe("3 files, 2 errors");
  });

  it("singular error", () => {
    const stats = freshStats();
    stats.bashCommands = 1;
    stats.bashErrors = 1;
    expect(buildSummary(stats)).toBe("1 error");
  });
});

// ─── Cycle 3: Last assistant text extraction ────────────────────────

describe("lastAssistantText()", () => {
  it("returns null for empty messages", () => {
    expect(lastAssistantText([])).toBeNull();
  });

  it("returns text from last assistant message", () => {
    const messages = [
      { role: "user" as const, content: "hello", timestamp: 1 },
      {
        role: "assistant" as const,
        content: [{ type: "text" as const, text: "I updated the file." }],
        api: "anthropic" as any,
        provider: "anthropic" as any,
        model: "sonnet-4",
        usage: { inputTokens: 0, outputTokens: 0 },
        stopReason: "stop" as const,
        timestamp: 2,
      },
    ];
    expect(lastAssistantText(messages as any)).toBe("I updated the file.");
  });

  it("truncates at 120 chars with '...'", () => {
    const longText = "a".repeat(200);
    const messages = [
      {
        role: "assistant" as const,
        content: [{ type: "text" as const, text: longText }],
        api: "anthropic" as any,
        provider: "anthropic" as any,
        model: "sonnet-4",
        usage: { inputTokens: 0, outputTokens: 0 },
        stopReason: "stop" as const,
        timestamp: 1,
      },
    ];
    const result = lastAssistantText(messages as any);
    expect(result).toBe("a".repeat(117) + "...");
    expect(result!.length).toBe(120);
  });

  it("skips non-text content", () => {
    const messages = [
      {
        role: "assistant" as const,
        content: [
          { type: "thinking" as const, thinking: "hmm" },
          { type: "text" as const, text: "Result here." },
        ],
        api: "anthropic" as any,
        provider: "anthropic" as any,
        model: "sonnet-4",
        usage: { inputTokens: 0, outputTokens: 0 },
        stopReason: "stop" as const,
        timestamp: 1,
      },
    ];
    expect(lastAssistantText(messages as any)).toBe("Result here.");
  });

  it("returns null if assistant has no text content", () => {
    const messages = [
      {
        role: "assistant" as const,
        content: [{ type: "thinking" as const, thinking: "hmm" }],
        api: "anthropic" as any,
        provider: "anthropic" as any,
        model: "sonnet-4",
        usage: { inputTokens: 0, outputTokens: 0 },
        stopReason: "stop" as const,
        timestamp: 1,
      },
    ];
    expect(lastAssistantText(messages as any)).toBeNull();
  });

  it("picks the last assistant message, not the first", () => {
    const messages = [
      {
        role: "assistant" as const,
        content: [{ type: "text" as const, text: "First response." }],
        api: "anthropic" as any,
        provider: "anthropic" as any,
        model: "sonnet-4",
        usage: { inputTokens: 0, outputTokens: 0 },
        stopReason: "stop" as const,
        timestamp: 1,
      },
      { role: "user" as const, content: "next", timestamp: 2 },
      {
        role: "assistant" as const,
        content: [{ type: "text" as const, text: "Second response." }],
        api: "anthropic" as any,
        provider: "anthropic" as any,
        model: "sonnet-4",
        usage: { inputTokens: 0, outputTokens: 0 },
        stopReason: "stop" as const,
        timestamp: 3,
      },
    ];
    expect(lastAssistantText(messages as any)).toBe("Second response.");
  });
});

// ─── Cycle 4: Notification call ─────────────────────────────────────

function fakeExec(): { exec: ExecFn; calls: Array<{ cmd: string; args: string[] }> } {
  const calls: Array<{ cmd: string; args: string[] }> = [];
  const exec: ExecFn = async (cmd, args) => {
    calls.push({ cmd, args });
    return { stdout: "", stderr: "", code: 0 };
  };
  return { exec, calls };
}

describe("sendNotification()", () => {
  it("calls notify-send with --app-name=pi, title, and body", async () => {
    const { exec, calls } = fakeExec();
    await sendNotification(exec, "pi", "Done", "main", "editor");
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe("notify-send");
    expect(calls[0].args).toEqual(["--app-name=pi", "pi", "[main/editor] Done"]);
  });

  it("formats body with session/window prefix", async () => {
    const { exec, calls } = fakeExec();
    await sendNotification(exec, "pi", "3 files, 2 errors", "work", "shell");
    expect(calls[0].args[2]).toBe("[work/shell] 3 files, 2 errors");
  });

  it("shows error when lastError is set (via body content)", async () => {
    const { exec, calls } = fakeExec();
    await sendNotification(exec, "pi", "Error: segfault", "main", "editor");
    expect(calls[0].args[2]).toBe("[main/editor] Error: segfault");
  });

  it("shows assistant text when provided as body", async () => {
    const { exec, calls } = fakeExec();
    await sendNotification(exec, "pi", "I fixed the bug.", "dev", "code");
    expect(calls[0].args[2]).toBe("[dev/code] I fixed the bug.");
  });

  it("shows summary when passed as body", async () => {
    const { exec, calls } = fakeExec();
    await sendNotification(exec, "pi", "Done", "dev", "code");
    expect(calls[0].args[2]).toBe("[dev/code] Done");
  });

  it("silently handles exec failures", async () => {
    const exec: ExecFn = async () => {
      throw new Error("ENOENT");
    };
    // Should not throw
    await sendNotification(exec, "pi", "Done", "main", "editor");
  });
});
