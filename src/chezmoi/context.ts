import { stat } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ChezmoiCli, succeeded } from './cli';

export type ChezmoiState =
  | 'ok' // binary present and source dir resolved
  | 'notInstalled' // binary not found / not launchable
  | 'notInitialized'; // binary present but `source-path` failed

/**
 * Resolves and caches global chezmoi facts (binary, source dir, home dir) once
 * at activation, and re-resolves on demand. Other collaborators read state from
 * here and subscribe to {@link onDidChange} for re-resolution events.
 */
export class ChezmoiContext {
  private generation = 0;
  private _state: ChezmoiState = 'notInstalled';
  private _sourceDir: string | undefined;

  private readonly _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChange = this._onDidChange.event;

  constructor(private readonly cli: ChezmoiCli) {}

  get state(): ChezmoiState {
    return this._state;
  }

  get available(): boolean {
    return this._state === 'ok';
  }

  get sourceDir(): string | undefined {
    return this._sourceDir;
  }

  get homeDir(): string {
    return os.homedir();
  }

  /** (Re-)resolve binary availability and source directory. */
  async initialize(): Promise<void> {
    const generation = ++this.generation;
    const installed = succeeded(await this.cli.exec(['--version'], { timeout: 5000 }));
    let sourceDir: string | undefined;
    if (installed) {
      const result = await this.cli.exec(['source-path'], { timeout: 5000 });
      const candidate = result.stdout.trim();
      // source-path also prints the default path before the first init.
      if (succeeded(result) && candidate && (await stat(candidate).catch(() => undefined))?.isDirectory()) {
        sourceDir = candidate;
      }
    }
    if (generation !== this.generation) {
      return;
    }
    this._sourceDir = sourceDir;
    this._state = !installed ? 'notInstalled' : sourceDir ? 'ok' : 'notInitialized';
    this._onDidChange.fire();
  }

  /** True when `fsPath` lives inside the resolved source directory. */
  isInsideSource(fsPath: string): boolean {
    if (!this._sourceDir) {
      return false;
    }
    const rel = path.relative(this._sourceDir, fsPath);
    return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
  }

  /** Source-relative path for a file inside the source dir, or undefined. */
  sourceRelPath(fsPath: string): string | undefined {
    if (!this.isInsideSource(fsPath)) {
      return undefined;
    }
    return path.relative(this._sourceDir!, fsPath).split(path.sep).join('/');
  }

  dispose(): void {
    this._onDidChange.dispose();
  }
}
