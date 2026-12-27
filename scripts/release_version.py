"""What one release consists of: a build for each supported Jellyfin line.

Revision zero is the release tag and the Jellyfin 10.11 build, revision one its Jellyfin 12 build.
Jellyfin only updates to a strictly newer version, so the higher revision carries people over when
they upgrade the server from 10.11 to 12.
"""
import re
from typing import NamedTuple


class Build(NamedTuple):
    framework: str
    abi: str  # The oldest server that can load it: Jellyfin offers it to that version and later.
    suffix: str
    revision: int


BUILDS = [Build('net9.0', '10.11.9.0', 'jf10.11', 0), Build('net10.0', '12.0.0.0', 'jf12', 1)]


def artifact_version(release, build):
    if not re.fullmatch(r'\d+\.\d+\.\d+\.0', release) or any(int(p) > 65534 for p in release.split('.')):
        raise ValueError('Release version must have four assembly-version parts and revision zero')
    return f'{release[:-1]}{build.revision}'


def archive_name(release, build):
    return f'jellysee-settings_{release}_{build.suffix}.zip'
