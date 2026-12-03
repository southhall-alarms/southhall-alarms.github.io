const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// A cached page must never load a script from a different deploy, so every
// local asset carries the same ?v= tag. Bump it on every deploy that changes
// a page's markup or scripts.
test('every page loads its local assets with one shared version tag', () => {
  const root = path.join(__dirname, '..');
  const versions = new Set();
  for (const page of ['index.html', 'math.html', 'visitors.html']) {
    const html = fs.readFileSync(path.join(root, page), 'utf8');
    const refs = [...html.matchAll(/(?:src|href)="((?:css|js)\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(refs.length > 0, page);
    for (const ref of refs) {
      const match = /^([^?]+)\?v=([\w.-]+)$/.exec(ref);
      assert.ok(match, `${page}: ${ref} has no ?v= tag`);
      assert.ok(fs.existsSync(path.join(root, match[1])), `${page}: ${match[1]} is missing`);
      versions.add(match[2]);
    }
  }
  assert.equal(versions.size, 1, `mixed versions: ${[...versions].join(', ')}`);
});
