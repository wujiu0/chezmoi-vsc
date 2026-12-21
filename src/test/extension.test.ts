import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension activation', () => {
  test('activates and registers all declared commands', async () => {
    const ext = vscode.extensions.all.find((e) => e.packageJSON?.name === 'chezmoi-vsc');
    assert.ok(ext, 'extension under development should be loaded');

    await ext.activate();

    const commands = await vscode.commands.getCommands(true);
    const declared: { command: string }[] = ext.packageJSON.contributes.commands;
    assert.ok(declared.length > 0);
    for (const { command: id } of declared) {
      assert.ok(commands.includes(id), `command ${id} should be registered`);
    }
  });
});
