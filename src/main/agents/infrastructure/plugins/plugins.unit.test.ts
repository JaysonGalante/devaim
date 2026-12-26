import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import ts from 'typescript';

const PLUGIN_FILE = /^(?!.*\.test\.ts$).*\.ts$/;
const LOADERS = new Set(['require', 'createRequire']);

describe('the plugins of the agent', () => {
  it('load only Node modules once OpenCode dropped their types, as it runs a copy of each file alone', () => {
    const files = fs.readdirSync(import.meta.dirname).filter((name) => PLUGIN_FILE.test(name));

    const otherLoads = files.flatMap((name) =>
      listLoads(stripTypeScriptTypes(fs.readFileSync(path.join(import.meta.dirname, name), 'utf8')))
        .filter((load) => !load.startsWith('node:'))
        .map((load) => `${name}: ${load}`),
    );

    assert.deepEqual(
      { files, otherLoads },
      { files: ['agent-event-plugin.ts', 'agent-message-plugin.ts', 'review-activity-plugin.ts'], otherLoads: [] },
    );
  });
});

// The modules that the code names in an import or an export, then each other way to reach a module or a file: import(),
// require() and import.meta.
function listLoads(code: string): string[] {
  const loads: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      loads.push((node.moduleSpecifier as ts.StringLiteral).text);
    }
    const isOtherWay =
      ts.isMetaProperty(node) ||
      (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) ||
      (ts.isIdentifier(node) && LOADERS.has(node.text));
    if (isOtherWay) loads.push(node.getText());
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('plugin.js', code, ts.ScriptTarget.Latest, true));
  return loads;
}
