import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@vscode/test-cli';

// Keep the OS login environment intact for Electron. Only the chezmoi
// subprocess should see a disposable home and dotfiles.
const home = mkdtempSync(join(process.platform === 'darwin' ? '/private/tmp' : tmpdir(), 'chez-vscode-'));
process.once('exit', () => rmSync(home, { recursive: true, force: true }));
const workspace = join(home, 'data', 'chezmoi');
mkdirSync(workspace, { recursive: true });
const profile = join(home, 'profile');
mkdirSync(join(profile, 'User'), { recursive: true });
const executable = join(home, 'test-chezmoi');
if (process.platform !== 'win32') {
  writeFileSync(
    executable,
    `#!/bin/sh
set -eu
exec env -i PATH="$PATH" HOME="$CHEZMOI_TEST_HOME" XDG_DATA_HOME="$CHEZMOI_TEST_HOME/data" chezmoi "$@"
`,
    { mode: 0o700 },
  );
}
writeFileSync(join(profile, 'User', 'settings.json'), JSON.stringify({ 'chezmoi.executable': executable }));

export default defineConfig({
  version: process.env.VSCODE_TEST_VERSION || 'stable',
  files: 'out/test/**/*.test.js',
  launchArgs: [
    '--user-data-dir=' + profile,
    '--disable-extensions',
    workspace,
    ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
  ],
  env: { CHEZMOI_TEST_HOME: home },
});
