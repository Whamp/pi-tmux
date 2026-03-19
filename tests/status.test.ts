import { describe, it, expect, vi } from "vitest";
import { TmuxClient, ExecFn } from "../extensions/tmux.js";
import {
  shortModelName,
  formatTokens,
  buildTitle,
  updateStatus,
  clearStatus,
} from "../extensions/status.js";

// ─── Cycle 1: shortModelName ───────────────────────────────────────

describe("shortModelName()", () => {
  it("strips date suffix from Anthropic models", () => {
    expect(
      shortModelName({ id: "claude-sonnet-4-20250514", provider: "anthropic" }),
    ).toBe("sonnet-4");
  });

  it("strips claude- prefix for Anthropic", () => {
    expect(
      shortModelName({ id: "claude-opus-4", provider: "anthropic" }),
    ).toBe("opus-4");
  });

  it("keeps non-Anthropic names intact (strips date only)", () => {
    expect(
      shortModelName({ id: "gpt-4o-2024-08-06", provider: "openai" }),
    ).toBe("gpt-4o");
  });

  it("handles Gemini date suffixes", () => {
    expect(
      shortModelName({
        id: "gemini-2.5-flash-preview-05-20",
        provider: "google",
      }),
    ).toBe("gemini-2.5-flash-preview");
  });

  it("handles models with no date suffix", () => {
    expect(
      shortModelName({ id: "gpt-4o", provider: "openai" }),
    ).toBe("gpt-4o");
  });

  it("handles Anthropic haiku with date", () => {
    expect(
      shortModelName({ id: "claude-haiku-3.5-20241022", provider: "anthropic" }),
    ).toBe("haiku-3.5");
  });
});

// ─── Cycle 2: formatTokens ─────────────────────────────────────────

describe("formatTokens()", () => {
  it("returns '?' for null", () => {
    expect(formatTokens(null)).toBe("?");
  });

  it("returns raw number below 1000", () => {
    expect(formatTokens(500)).toBe("500");
  });

  it("returns one decimal for 1k-10k range", () => {
    expect(formatTokens(1234)).toBe("1.2k");
  });

  it("returns rounded k for 10k+", () => {
    expect(formatTokens(123456)).toBe("123k");
  });

  it("returns '0' for zero", () => {
    expect(formatTokens(0)).toBe("0");
  });

  it("handles exact 1000", () => {
    expect(formatTokens(1000)).toBe("1.0k");
  });

  it("handles exact 10000", () => {
    expect(formatTokens(10000)).toBe("10k");
  });
});

// ─── Cycle 3: buildTitle ───────────────────────────────────────────

describe("buildTitle()", () => {
  it("builds title without tokens", () => {
    expect(buildTitle("sonnet-4", "Running", null)).toBe(
      "pi: sonnet-4 | Running",
    );
  });

  it("builds title with tokens", () => {
    expect(buildTitle("sonnet-4", "Idle", "45k/200k")).toBe(
      "pi: sonnet-4 | Idle | 45k/200k",
    );
  });

  it("builds title with undefined tokens", () => {
    expect(buildTitle("opus-4", "Running")).toBe("pi: opus-4 | Running");
  });
});

// ─── Cycle 4: updateStatus / clearStatus ───────────────────────────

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

describe("updateStatus()", () => {
  it("calls setPaneTitle with formatted title", async () => {
    const { exec, calls } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
      TMUX_PANE: "%0",
    });

    await updateStatus(client, "sonnet-4", "Running", "45k/200k");

    expect(calls).toHaveLength(1);
    expect(calls[0].args).toEqual([
      "select-pane",
      "-t",
      "%0",
      "-T",
      "pi: sonnet-4 | Running | 45k/200k",
    ]);
  });

  it("omits tokens segment when null", async () => {
    const { exec, calls } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
      TMUX_PANE: "%0",
    });

    await updateStatus(client, "opus-4", "Idle", null);

    expect(calls).toHaveLength(1);
    expect(calls[0].args).toEqual([
      "select-pane",
      "-t",
      "%0",
      "-T",
      "pi: opus-4 | Idle",
    ]);
  });
});

describe("clearStatus()", () => {
  it("calls setPaneTitle with empty string", async () => {
    const { exec, calls } = fakeExec();
    const client = new TmuxClient(exec, {
      TMUX: "/tmp/tmux-1000/default,12345,0",
      TMUX_PANE: "%0",
    });

    await clearStatus(client);

    expect(calls).toHaveLength(1);
    expect(calls[0].args).toEqual([
      "select-pane",
      "-t",
      "%0",
      "-T",
      "",
    ]);
  });
});
