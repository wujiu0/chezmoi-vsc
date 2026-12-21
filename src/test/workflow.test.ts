import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { ChezmoiCli } from '../chezmoi/cli';
import { ChezmoiContext } from '../chezmoi/context';
import { buildCommitAndPushCommands, buildUpdateArgs } from '../features/git/sync';
import { buildInitArgs } from '../features/init/init';
import { PreviewProvider, templatePreviewUri } from '../features/preview/provider';
import { GitSyncService } from '../services/gitSyncService';
import { StatusService } from '../services/statusService';

suite('Real chezmoi workflows', function () {
  this.timeout(30000);
  let home: string;
  let source: string;
  let cli: ChezmoiCli;
  let context: ChezmoiContext;
  let status: StatusService;

  setup(async function () {
    if (process.platform === 'win32' || process.env.CHEZMOI_INTEGRATION !== '1') {
      this.skip();
    }
    home = await mkdtemp(path.join(tmpdir(), 'chez-test-'));
    source = path.join(home, 'custom source');
    // Run every subprocess with a disposable HOME, no inherited Git config
    // or credentials, and no network remote.
    const wrapper = path.join(home, 'isolated-cli');
    await writeFile(
      wrapper,
      `#!/bin/sh
set -eu
cd "$(dirname "$0")"
exec env -i PATH="$PATH" HOME="$PWD" GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 chezmoi "$@"
`,
      { mode: 0o700 },
    );
    cli = new ChezmoiCli(() => ({ binary: wrapper, sourceDir: source }));
    context = new ChezmoiContext(cli);
    status = new StatusService(cli, context);
    await context.initialize();
  });

  teardown(async () => {
    status?.dispose();
    context?.dispose();
    if (home) {
      await rm(home, { recursive: true, force: true });
    }
  });

  async function run(args: string[]) {
    const result = await cli.exec(args, { timeout: 10000 });
    assert.equal(result.code, 0, result.stderr);
  }

  async function initialize() {
    await run(buildInitArgs(undefined, false));
    await context.initialize();
    assert.equal(context.state, 'ok');
    assert.equal(context.sourceDir, source);
  }

  test('concurrent queries share one execution, but a later refresh reads new data', async () => {
    await initialize();
    const first = cli.query(['status'], source);
    assert.equal(cli.query(['status'], source), first);
    assert.equal((await first).stdout, '');
    await writeFile(path.join(source, 'dot_new'), 'new');
    assert.match((await cli.query(['status'], source)).stdout, / A \.new/);
  });

  test('missing source → init → status → apply → clean, with a non-default source', async () => {
    assert.equal(context.state, 'notInitialized');
    await initialize();
    await writeFile(path.join(source, 'dot_example'), '你好\n');
    await status.refresh();
    assert.equal(status.state.error, '');
    assert.deepEqual(status.state.managed, ['.example']);
    assert.equal(status.state.entries[0]?.targetRelPath, '.example');
    await run(['apply']);
    assert.equal(await readFile(path.join(home, '.example'), 'utf8'), '你好\n');
    await status.refresh();
    assert.equal(status.pendingCount, 0);
    await writeFile(path.join(source, 'dot_bad.tmpl'), '{{');
    await status.refresh();
    assert.match(status.state.error, /dot_bad/);
    assert.ok(status.state.managed.includes('.example'));
    await rm(path.join(source, 'dot_bad.tmpl'));
    await status.refresh();
    assert.equal(status.state.error, '');
  });

  test('age permission failure keeps other changes and managed files, then recovers', async () => {
    await initialize();
    const configDir = path.join(home, '.config', 'chezmoi');
    const key = path.join(home, 'test-key');
    await mkdir(configDir, { recursive: true });
    await writeFile(key, 'not a real key');
    await chmod(key, 0o644);
    await writeFile(
      path.join(configDir, 'chezmoi.toml'),
      'encryption = "age"\n[age]\nidentity = ' + JSON.stringify(key),
    );
    const bad = path.join(source, 'encrypted_dot_bad.age');
    await writeFile(bad, 'test fixture');
    await writeFile(path.join(source, 'dot_aaa'), 'first');
    await writeFile(path.join(source, 'dot_zzz'), 'last');
    const warnings: string[] = [];
    status.onDidWarn((message) => warnings.push(message));
    await status.refresh();
    await status.refresh();
    assert.equal(warnings.length, 1);
    const original = await cli.exec(['status'], { cwd: source });
    assert.match(original.stderr, /identity file has group and\/or world permissions/);
    assert.equal(warnings[0], original.stderr.trimEnd());
    assert.equal(status.state.changesWarning, 'Encrypted files excluded.');
    assert.equal(status.state.managedWarning, '');
    assert.deepEqual(
      status.state.entries.map((entry) => entry.targetRelPath),
      ['.aaa', '.zzz'],
    );
    assert.deepEqual(status.state.managed, ['.aaa', '.bad', '.zzz']);
    assert.ok(status.state.encrypted?.has('.bad'));
    await rm(bad);
    await status.refresh();
    assert.equal(status.state.error, '');
    assert.equal(status.pendingCount, 2);
    assert.equal(warnings.length, 1);
    await writeFile(bad, 'test fixture');
    await status.refresh();
    assert.equal(warnings.length, 2);
  });

  test('renders templates, reports syntax errors inline and skips encrypted or unrelated files', async () => {
    await initialize();
    const provider = new PreviewProvider(cli, context);
    const file = path.join(source, 'dot_demo.tmpl');
    const render = (fileName: string) => provider.provideTextDocumentContent(templatePreviewUri(fileName));
    try {
      await writeFile(file, 'os={{ .chezmoi.os }}');
      assert.equal(await render(file), 'os=' + process.platform);
      await writeFile(file, '{{');
      assert.match(await render(file), /^# chezmoi error:/);
      assert.match(await render(path.join(source, 'encrypted_private_secret')), /encrypted file/);
      assert.match(await render(path.join(home, 'outside')), /outside/);
    } finally {
      provider.dispose();
    }
  });

  test('local Git remote: push, ahead/behind and update with apply', async () => {
    await initialize();
    const remote = path.join(home, 'remote.git');
    const peer = path.join(home, 'peer');
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: home,
        env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' },
        stdio: 'pipe',
      });
    git('config', '--global', 'user.email', 'local@example.invalid');
    git('config', '--global', 'user.name', 'Local test');
    git('init', '--bare', remote);
    git('-C', source, 'remote', 'add', 'origin', remote);
    await writeFile(path.join(source, 'dot_example'), 'one');
    git('-C', source, 'add', '.');
    git('-C', source, 'commit', '-m', 'initial');
    git('-C', source, 'push', '-u', 'origin', 'HEAD');
    const sync = new GitSyncService(cli, context);
    await writeFile(path.join(source, 'dot_example'), 'two');
    const commands = buildCommitAndPushCommands("user's update");
    for (const args of commands.slice(0, 2)) {
      await run(args);
    }
    await sync.refresh();
    assert.equal(sync.state?.ahead, 1);
    await run(commands[2]!);
    git('clone', remote, peer);
    assert.equal(await readFile(path.join(peer, 'dot_example'), 'utf8'), 'two');
    await writeFile(path.join(peer, 'dot_example'), 'three');
    git('-C', peer, 'commit', '-am', 'peer update');
    git('-C', peer, 'push');
    git('-C', source, 'fetch');
    await sync.refresh();
    assert.equal(sync.state?.behind, 1);
    await run(buildUpdateArgs());
    assert.equal(await readFile(path.join(home, '.example'), 'utf8'), 'three');
    await sync.refresh();
    assert.deepEqual(sync.state, { ahead: 0, behind: 0, hasUpstream: true });
  });
});
