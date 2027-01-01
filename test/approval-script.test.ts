import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approvalHtml } from '../src/private/page.ts';

// The page's script is joined from many files that share one scope, where a second function of the same name silently replaces the first.
test('no two parts of the approval page define the same name', () => {
  const names = [...approvalHtml().matchAll(/^ {2}(?:async )?(?:function\*?|const|let|class) +([\w$]+)/gm)].map(m => m[1]!);
  assert.ok(names.length > 100);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
});

test('the joined script can be read as one program', () => {
  const script = /<script[^>]*>([\s\S]*)<\/script>/.exec(approvalHtml())![1]!;
  assert.doesNotThrow(() => new Function(script)); // Read, not run.
});
