#!/usr/bin/env python3
"""Package only the plugin DLL and metadata, never Jellyfin or NuGet assemblies.

One release makes a zip for each supported Jellyfin line (see release_version.py).
The same commit always gives the same bytes: SOURCE_DATE_EPOCH, else the commit's own time.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import xml.etree.ElementTree as ET
import zipfile

from release_version import BUILDS, archive_name, artifact_version

ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT / 'Jellyfin.Plugin.JellySeeSettings'
DLL = PROJECT.name + '.dll'


def declared():
    return ET.parse(PROJECT / (PROJECT.name + '.csproj')).findtext('.//ReleaseVersion')


def commit_time():
    given = os.environ.get('SOURCE_DATE_EPOCH')
    return int(given or subprocess.check_output(['git', 'show', '-s', '--format=%ct', 'HEAD'], cwd=ROOT, text=True))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--version', default=declared())
    ap.add_argument('--notes', type=Path, help='Release notes. Left out for a local build.')
    args = ap.parse_args()
    if args.version != declared():
        raise SystemExit('The tag must match ReleaseVersion in the project')
    stamp = datetime.fromtimestamp(commit_time(), timezone.utc)
    # The catalogue entry and the package describe the plugin in the same words.
    entry = json.loads((ROOT / 'manifest.json').read_text())[0]
    dist = ROOT / 'dist'
    dist.mkdir(exist_ok=True)
    sums = []
    for build in BUILDS:
        meta = {key: entry[key] for key in ('guid', 'name', 'description', 'overview', 'owner', 'category')} | dict(
            version=artifact_version(args.version, build), targetAbi=build.abi, assemblies=[DLL],
            changelog=args.notes.read_text().strip() if args.notes else 'Local build',
            timestamp=stamp.strftime('%Y-%m-%dT%H:%M:%SZ'), status=0, autoUpdate=True)
        target = dist / archive_name(args.version, build)
        with zipfile.ZipFile(target, 'w') as archive:
            for name, data in [(DLL, (PROJECT / 'bin' / 'Release' / build.framework / DLL).read_bytes()),
                               ('meta.json', (json.dumps(meta, indent=2) + '\n').encode()),
                               ('LICENSE', (ROOT / 'LICENSE').read_bytes())]:
                info = zipfile.ZipInfo(name, stamp.timetuple()[:6])
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                archive.writestr(info, data, compresslevel=9)
        sums.append(f'{hashlib.sha256(target.read_bytes()).hexdigest()}  {target.name}')
    (dist / 'SHA256SUMS.txt').write_text('\n'.join(sums) + '\n')


if __name__ == '__main__':
    main()
