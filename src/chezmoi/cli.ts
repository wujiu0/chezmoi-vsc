import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import * as path from 'node:path';

export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number;
  timedOut: boolean;
}

interface ExecOptions {
  cwd?: string | undefined;
  timeout?: number;
  stdin?: string;
}

interface CliConfig {
  binary: string;
  sourceDir: string;
}

export function succeeded(result: ExecResult): boolean {
  return result.code === 0 && !result.timedOut;
}

export class ChezmoiCli {
  private readonly pending = new Map<string, Promise<ExecResult>>();

  constructor(
    private readonly config: () => CliConfig,
    private readonly log?: (args: string[], result: ExecResult) => void,
  ) {}

  // Interactive terminal commands and background reads must target the same repository.
  command(args: string[]): [string, ...string[]] {
    const { binary, sourceDir } = this.config();
    const source = sourceDir.trim();
    if (!source || args[0] === '--version') {
      return [binary, ...args];
    }
    const dir = source.startsWith('~/') ? path.join(homedir(), source.slice(2)) : path.resolve(source);
    return [binary, '--source', dir, ...args];
  }

  /** Share concurrent background queries only; never cache writes or template input. */
  query(args: string[], cwd: string, timeout = 15000): Promise<ExecResult> {
    const command = this.command(args);
    const key = JSON.stringify([cwd, timeout, ...command]);
    const existing = this.pending.get(key);
    if (existing) {
      return existing;
    }
    const result = this.run(command, { cwd, timeout }).finally(() => this.pending.delete(key));
    this.pending.set(key, result);
    return result;
  }

  exec(args: string[], options: ExecOptions = {}): Promise<ExecResult> {
    return this.run(this.command(args), options);
  }

  private async run([binary, ...args]: [string, ...string[]], options: ExecOptions): Promise<ExecResult> {
    const result = await new Promise<ExecResult>((resolve, reject) => {
      const child = spawn(binary, args, { cwd: options.cwd });
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      const timer =
        options.timeout && options.timeout > 0
          ? setTimeout(() => {
              timedOut = true;
              child.kill('SIGKILL');
            }, options.timeout)
          : undefined;

      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        stderr += chunk;
      });
      child.once('error', reject);
      child.once('close', (code) => {
        clearTimeout(timer);
        resolve({ stdout, stderr, code: code ?? -1, timedOut });
      });
      // A failed command can close stdin before consuming the whole template.
      child.stdin.on('error', () => {});
      child.stdin.end(options.stdin ?? '');
    }).catch((error: unknown) => ({
      code: -1,
      timedOut: false,
      stdout: '',
      stderr: error instanceof Error ? error.message : String(error),
    }));
    this.log?.(args, result);
    return result;
  }
}
