import * as vscode from 'vscode';
import { succeeded, type ChezmoiCli, type ExecResult } from '../chezmoi/cli';
import type { ChezmoiContext } from '../chezmoi/context';
import { parseManaged, parseStatus, type StatusEntry } from '../chezmoi/status';

interface StatusSnapshot {
  entries: readonly StatusEntry[];
  managed: readonly string[];
  // Unknown is different from a successful query returning no encrypted files.
  encrypted: ReadonlySet<string> | undefined;
  changesWarning: string;
  managedWarning: string;
  error: string;
}

const empty: StatusSnapshot = {
  entries: [],
  managed: [],
  encrypted: new Set(),
  changesWarning: '',
  managedWarning: '',
  error: '',
};

function isEncryptionError(stderr: string, encrypted: ReadonlySet<string> | undefined): boolean {
  return (
    stderr.includes('identity file has group and/or world permissions') ||
    stderr.split('\n').some((line) => {
      const target = /^chezmoi: (.+?): /.exec(line)?.[1];
      return target && encrypted?.has(target);
    })
  );
}

function snapshot(status: ExecResult, managed: ExecResult, metadata: ExecResult): StatusSnapshot {
  const entries = parseStatus(status.stdout);
  const encrypted = succeeded(metadata) ? new Set(parseManaged(metadata.stdout)) : undefined;
  const missingMetadata = encrypted ? '' : 'Encryption status unavailable.';
  let changesWarning = missingMetadata;
  if (!succeeded(status)) {
    changesWarning = entries.length ? 'Changes incomplete.' : 'Could not read changes.';
  }
  const managedWarning = succeeded(managed) ? missingMetadata : 'Could not list managed files.';
  const failure = [status, managed, metadata].find((result) => !succeeded(result) && result.stderr.trim());
  return {
    entries,
    managed: succeeded(managed) ? parseManaged(managed.stdout) : [],
    encrypted,
    changesWarning,
    managedWarning,
    error: failure?.stderr.trimEnd() || changesWarning || managedWarning,
  };
}

/** Publish one consistent snapshot per refresh, even if one of the reads fails. */
export class StatusService {
  private current = empty;
  private generation = 0;
  private sourceDir: string | undefined;
  private readonly changed = new vscode.EventEmitter<readonly StatusEntry[]>();
  private readonly warned = new vscode.EventEmitter<string>();
  readonly onDidChange = this.changed.event;
  readonly onDidWarn = this.warned.event;

  constructor(
    private readonly cli: ChezmoiCli,
    private readonly context: ChezmoiContext,
  ) {}

  get state(): Readonly<StatusSnapshot> {
    return this.current;
  }

  get pendingCount(): number {
    return this.current.entries.length;
  }

  async refresh(): Promise<void> {
    const generation = ++this.generation;
    const cwd = this.context.sourceDir;
    const next = cwd ? await this.load(cwd) : empty;
    if (generation !== this.generation || cwd !== this.context.sourceDir) {
      return;
    }

    const notify = next.error && (cwd !== this.sourceDir || next.error !== this.current.error);
    this.current = next;
    this.sourceDir = cwd;
    this.changed.fire(next.entries);
    if (notify) {
      this.warned.fire(next.error);
    }
  }

  private async load(cwd: string): Promise<StatusSnapshot> {
    const [status, managed, metadata] = await Promise.all([
      this.cli.query(['status'], cwd),
      this.cli.query(['managed', '--include=files,symlinks'], cwd),
      this.cli.query(['managed', '--include=encrypted'], cwd),
    ]);

    const next = snapshot(status, managed, metadata);
    // An encrypted entry can abort the walk before status prints any rows.
    if (
      succeeded(status) ||
      status.timedOut ||
      cwd !== this.context.sourceDir ||
      !isEncryptionError(status.stderr, next.encrypted)
    ) {
      return next;
    }
    const retry = await this.cli.query(['status', '--exclude=encrypted'], cwd);
    if (succeeded(retry)) {
      next.entries = parseStatus(retry.stdout);
      next.changesWarning = 'Encrypted files excluded.';
    }
    return next;
  }

  dispose(): void {
    this.generation++;
    this.changed.dispose();
    this.warned.dispose();
  }
}
