"""Verify exact Node-only payload in the new candidate and official source archive."""
import hashlib
import json
from pathlib import Path
import sys
import zipfile

candidate, runtime = map(Path, sys.argv[1:])
prefix = 'core/tools/node/'
original = 'node-v24.24.0-win-x64/'
allowed = {'node.exe', 'LICENSE', 'README.md', 'CHANGELOG.md'}
marker = 'CLI-GRAPH-NODE-ONLY.txt'
with zipfile.ZipFile(candidate) as package, zipfile.ZipFile(runtime) as source:
    names = package.namelist()
    assert len(names) == len(set(n.casefold() for n in names)), 'duplicate member'
    assert {n for n in names if n.startswith(prefix)} == {prefix+n for n in allowed|{marker}}, 'unexpected bundled Node payload'
    for name in allowed:
        assert package.read(prefix+name) == source.read(original+name), name+' differs from pinned official archive'
    pins = json.loads(package.read('RUNTIME-PINS.json'))
    assert pins['package_manager'] == 'not_bundled_security_review_pending'
    assert set(pins['node_packaged_files']) == allowed
    manifest = dict((n, h) for h,n in (line.split('  ',1) for line in package.read('PORTABLE-SHA256SUMS.txt').decode().splitlines()))
    for name in allowed|{marker}:
        assert hashlib.sha256(package.read(prefix+name)).hexdigest() == manifest[prefix+name]
print('Node-only candidate verified: exact executable and notices, no npm/npx/Corepack dependency payload.')
