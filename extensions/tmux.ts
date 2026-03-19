export type ExecFn = (
  cmd: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string; code: number }>;

export interface SessionInfo {
  name: string;
  windows: number;
  attached: boolean;
}

export interface WindowInfo {
  index: number;
  name: string;
  active: boolean;
  panes: number;
}

export interface PaneInfo {
  id: string;
  index: number;
  active: boolean;
  width: number;
  height: number;
  cwd: string;
  title: string;
}

interface TmuxEnv {
  TMUX?: string;
  TMUX_PANE?: string;
  PI_TMUX_DISABLE?: string;
}

const SEP = "\t";

export class TmuxClient {
  private exec: ExecFn;
  private env: TmuxEnv;

  constructor(exec: ExecFn, env?: TmuxEnv) {
    this.exec = exec;
    this.env = env ?? {
      TMUX: process.env.TMUX,
      TMUX_PANE: process.env.TMUX_PANE,
      PI_TMUX_DISABLE: process.env.PI_TMUX_DISABLE,
    };
  }

  get available(): boolean {
    if (this.env.PI_TMUX_DISABLE === "1") return false;
    return !!this.env.TMUX;
  }

  async run(args: string[]): Promise<string | null> {
    try {
      const result = await this.exec("tmux", args);
      if (result.code !== 0) return null;
      return result.stdout;
    } catch {
      return null;
    }
  }

  async setPaneTitle(title: string): Promise<boolean> {
    const paneId = this.env.TMUX_PANE;
    if (!paneId) return false;
    const result = await this.run(["select-pane", "-t", paneId, "-T", title]);
    return result !== null;
  }

  async listSessions(): Promise<SessionInfo[]> {
    const format = `#{session_name}${SEP}#{session_windows}${SEP}#{session_attached}`;
    const output = await this.run(["list-sessions", "-F", format]);
    if (!output) return [];
    return parseLines(output, (parts) => ({
      name: parts[0],
      windows: parseInt(parts[1], 10),
      attached: parts[2] === "1",
    }));
  }

  async listWindows(session?: string): Promise<WindowInfo[]> {
    const format = `#{window_index}${SEP}#{window_name}${SEP}#{window_active}${SEP}#{window_panes}`;
    const args = ["list-windows", "-F", format];
    if (session) {
      args.push("-t", session);
    } else {
      args.push("-a");
    }
    const output = await this.run(args);
    if (!output) return [];
    return parseLines(output, (parts) => ({
      index: parseInt(parts[0], 10),
      name: parts[1],
      active: parts[2] === "1",
      panes: parseInt(parts[3], 10),
    }));
  }

  async listPanes(target?: string): Promise<PaneInfo[]> {
    const format = `#{pane_id}${SEP}#{pane_index}${SEP}#{pane_active}${SEP}#{pane_width}${SEP}#{pane_height}${SEP}#{pane_current_path}${SEP}#{pane_title}`;
    const args = ["list-panes", "-F", format];
    if (target) {
      args.push("-t", target);
    } else {
      args.push("-a");
    }
    const output = await this.run(args);
    if (!output) return [];
    return parseLines(output, (parts) => ({
      id: parts[0],
      index: parseInt(parts[1], 10),
      active: parts[2] === "1",
      width: parseInt(parts[3], 10),
      height: parseInt(parts[4], 10),
      cwd: parts[5],
      title: parts[6],
    }));
  }

  async splitWindow(
    direction: "h" | "v",
    cwd?: string,
  ): Promise<string | null> {
    const args = ["split-window", `-${direction}`, "-P", "-F", "#{pane_id}"];
    if (cwd) args.push("-c", cwd);
    const output = await this.run(args);
    if (!output) return null;
    return output.trim();
  }

  async sendKeys(paneId: string, keys: string): Promise<boolean> {
    const result = await this.run(["send-keys", "-t", paneId, keys]);
    return result !== null;
  }

  async selectPane(paneId: string): Promise<boolean> {
    const result = await this.run(["select-pane", "-t", paneId]);
    return result !== null;
  }

  async killPane(paneId: string): Promise<boolean> {
    const result = await this.run(["kill-pane", "-t", paneId]);
    return result !== null;
  }

  async getSessionName(): Promise<string | null> {
    const output = await this.run(["display-message", "-p", "#S"]);
    if (!output) return null;
    return output.trim();
  }

  async getWindowName(): Promise<string | null> {
    const output = await this.run(["display-message", "-p", "#W"]);
    if (!output) return null;
    return output.trim();
  }
}

function parseLines<T>(
  output: string,
  mapper: (parts: string[]) => T,
): T[] {
  return output
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => mapper(line.split(SEP)));
}
