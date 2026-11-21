import { readdir, readFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { join, relative } from 'node:path';
import ts from 'typescript-ast';

const errors = [];
const builtins = new Set(builtinModules);
const forbiddenGlobals = new Set(['window', 'document', 'DOMParser', 'localStorage', 'sessionStorage', 'process', 'Buffer']);
function forbiddenModule(name) {
  return name.startsWith('node:') || builtins.has(name) || /^(?:react(?:-dom)?(?:\/|$)|@tauri-apps\/|tauri-plugin|(?:\.\.?\/)+apps\/)/.test(name);
}

async function scan(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) { await scan(path); continue; }
    if (!/\.[cm]?[jt]sx?$/.test(path)) continue;
    const file = ts.createSourceFile(path, await readFile(path, 'utf8'), ts.ScriptTarget.Latest, true);
    function fail(node, name) {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
      errors.push(`${relative(process.cwd(), path)}:${line} ${name}`);
    }
    function walk(node) {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier &&
          ts.isStringLiteral(node.moduleSpecifier) && forbiddenModule(node.moduleSpecifier.text)) fail(node, node.moduleSpecifier.text);
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(file) === 'require')) {
        const [specifier] = node.arguments;
        if (!specifier || !ts.isStringLiteral(specifier) || forbiddenModule(specifier.text)) fail(node, node.getText(file));
      }
      if (ts.isIdentifier(node) && forbiddenGlobals.has(node.text) &&
          !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node && node.parent.expression.getText(file) !== 'globalThis') &&
          !((ts.isPropertyAssignment(node.parent) || ts.isPropertySignature(node.parent)) && node.parent.name === node)) fail(node, node.text);
      ts.forEachChild(node, walk);
    }
    walk(file);
  }
}

await Promise.all(['core', 'schema', 'bank'].map(name => scan(join('packages', name, 'src'))));
if (errors.length) {
  console.error(errors.sort().join('\n'));
  process.exitCode = 1;
} else console.log('Core, schema and bank platform boundaries verified.');
