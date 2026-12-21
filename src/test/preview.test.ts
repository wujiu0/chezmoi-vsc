import * as assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import { templatePreviewUri } from '../features/preview/provider';

suite('Live preview in the extension host', () => {
  test('two simultaneous edits refresh both previews from unsaved buffers', async function () {
    this.timeout(15000);
    const home = process.env.CHEZMOI_TEST_HOME;
    if (!home || process.env.CHEZMOI_INTEGRATION !== '1' || process.platform === 'win32') {
      this.skip();
    }
    const source = join(home, 'data', 'chezmoi');
    const files = ['dot_zshrc.tmpl', 'dot_bashrc.tmpl'].map((name) => join(source, name));
    for (const file of files) {
      await writeFile(file, 'os={{ .chezmoi.os }}');
    }
    await vscode.commands.executeCommand('chezmoi-vsc.refresh');
    const edit = new vscode.WorkspaceEdit();
    const previews: vscode.TextDocument[] = [];
    const docs: vscode.TextDocument[] = [];
    try {
      for (const file of files) {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        docs.push(doc);
        await vscode.commands.executeCommand('chezmoi-vsc.openPreviewToSide', doc.uri);
        const preview = await vscode.workspace.openTextDocument(templatePreviewUri(doc.uri.fsPath));
        previews.push(preview);
        assert.equal(preview.getText(), 'os=' + process.platform);
        assert.equal(preview.languageId, 'shellscript');
        edit.insert(doc.uri, new vscode.Position(0, 0), 'edited ');
      }
      assert.ok(await vscode.workspace.applyEdit(edit));
      for (let i = 0; i < 50 && previews.some((doc) => !doc.getText().startsWith('edited ')); i++) {
        await delay(100);
      }
      for (const preview of previews) {
        assert.equal(preview.getText(), 'edited os=' + process.platform);
      }
    } finally {
      for (const doc of docs) {
        if (doc.isDirty) {
          await doc.save();
        }
      }
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  });
});
