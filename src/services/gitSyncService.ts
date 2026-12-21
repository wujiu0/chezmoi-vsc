import * as vscode from 'vscode';
import { ChezmoiCli, succeeded } from '../chezmoi/cli';
import type { ChezmoiContext } from '../chezmoi/context';
import { parseAheadBehind, type AheadBehind } from '../features/git/sync';

export class GitSyncService {
  private generation = 0;
  private _state: AheadBehind | undefined;

  constructor(
    private readonly cli: ChezmoiCli,
    private readonly context: ChezmoiContext,
  ) {}

  get state(): AheadBehind | undefined {
    return this._state;
  }

  async refresh(): Promise<void> {
    const generation = ++this.generation;
    const cwd = this.context.sourceDir;
    if (!cwd || !vscode.workspace.getConfiguration('chezmoi').get<boolean>('git.aheadBehind', true)) {
      this._state = undefined;
      return;
    }

    const result = await this.cli.query(
      ['git', '--', 'rev-list', '--left-right', '--count', '@{upstream}...HEAD'],
      cwd,
      5000,
    );
    if (generation === this.generation && cwd === this.context.sourceDir) {
      // No upstream, detached HEAD and a non-Git source are normal states.
      this._state = parseAheadBehind(succeeded(result) ? result.stdout : '');
    }
  }
}
