#!/usr/bin/env python3
"""Add a release to manifest.json, the plugin repository that Jellyfin servers read."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import zipfile

from release_version import BUILDS, archive_name, artifact_version

ROOT = Path(__file__).resolve().parents[1]


def entry(release, build, changelog, base_url):
    archive = ROOT / 'dist' / archive_name(release, build)
    version = artifact_version(release, build)
    with zipfile.ZipFile(archive) as package:
        meta = json.loads(package.read('meta.json'))
    if (meta['version'], meta['targetAbi']) != (version, build.abi):
        raise SystemExit(f'{archive.name} was not built for {version} on {build.abi}')
    return dict(version=version, changelog=changelog, targetAbi=build.abi, sourceUrl=f'{base_url}/{archive.name}',
                checksum=hashlib.md5(archive.read_bytes()).hexdigest(),  # The format Jellyfin checks.
                timestamp=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'))


def number(version):
    return tuple(map(int, version.split('.')))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--manifest', type=Path, default=ROOT / 'manifest.json')
    ap.add_argument('--version', required=True)
    ap.add_argument('--changelog-file', type=Path, required=True)
    ap.add_argument('--base-url', required=True, help='Where the zips can be downloaded')
    args = ap.parse_args()
    manifest = json.loads(args.manifest.read_text())
    added = [entry(args.version, build, args.changelog_file.read_text().strip(), args.base_url) for build in BUILDS]
    replaced = {e['version'] for e in added}
    versions = [v for v in manifest[0]['versions'] if v['version'] not in replaced] + added
    manifest[0]['versions'] = sorted(versions, key=lambda v: number(v['version']), reverse=True)
    args.manifest.write_text(json.dumps(manifest, indent=4) + '\n')


if __name__ == '__main__':
    main()
