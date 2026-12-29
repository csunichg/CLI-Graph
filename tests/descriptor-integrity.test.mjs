import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';

// This checks the actual checked-out bytes, not a regenerated fixture. In particular,
// Windows Git checkout must not translate the pinned JSON descriptors to CRLF.
test('checked-out declarative DLC descriptors match every pinned byte digest', () => {
  const index = JSON.parse(fs.readFileSync(new URL('../modules/release-index-v1.json', import.meta.url), 'utf8'));
  assert.equal(index.packages.length, 3);
  for (const pkg of index.packages) {
    const bytes = fs.readFileSync(new URL('../dist/dlc/' + pkg.filename, import.meta.url));
    assert.equal(bytes.length, pkg.size, pkg.id + ' descriptor size');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), pkg.sha256, pkg.id + ' descriptor digest');
  }
});
