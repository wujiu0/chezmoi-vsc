import * as vscode from 'vscode';
import type { ExecResult } from '../chezmoi/cli';

/** Thin wrapper over an OutputChannel; logs background commands without their stdout. */
export class Logger {
  private readonly channel = vscode.window.createOutputChannel('chezmoi');

  command(args: string[], result: ExecResult): void {
    const status = result.timedOut ? 'timeout' : `exit ${result.code}`;
    this.channel.appendLine(`$ chezmoi ${args.join(' ')}  (${status})`);
    if (result.stderr.trim().length > 0) {
      this.channel.appendLine(result.stderr.trimEnd());
    }
  }

  show(): void {
    this.channel.show(true);
  }

  dispose(): void {
    this.channel.dispose();
  }
}
