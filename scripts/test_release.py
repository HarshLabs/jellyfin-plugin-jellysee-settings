"""Offline packaging and catalogue checks. Run after the Release build."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
import zipfile

from package import DLL, ROOT, declared
from release_version import BUILDS, archive_name, artifact_version

VERSION = declared()


def number(value):
    return tuple(map(int, value.split('.')))


def offered(versions, server, installed='0.0.0.0'):
    """What Jellyfin installs: the newest version whose targetAbi the server reaches (InstallationManager)."""
    found = [v for v in versions if number(v['targetAbi']) <= number(server) and number(v['version']) > number(installed)]
    return max(found, key=lambda v: number(v['version']), default={}).get('version')


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.notes = Path(self.folder.name) / 'notes.txt'
        self.notes.write_text('What people read in the catalogue.\n')

    def script(self, name, *args):
        subprocess.run([sys.executable, ROOT / 'scripts' / name, '--version', VERSION, *args], check=True)

    def test_package_and_catalogue(self):
        self.script('package.py', '--notes', self.notes)
        packages = {build: ROOT / 'dist' / archive_name(VERSION, build) for build in BUILDS}
        first = {build: path.read_bytes() for build, path in packages.items()}
        for build, path in packages.items():
            with zipfile.ZipFile(path) as package:
                self.assertEqual(set(package.namelist()), {DLL, 'meta.json', 'LICENSE'})
                meta = json.loads(package.read('meta.json'))
            self.assertEqual((meta['version'], meta['targetAbi']), (artifact_version(VERSION, build), build.abi))
            self.assertTrue(meta['autoUpdate'])
        self.script('package.py', '--notes', self.notes)
        self.assertEqual(first, {build: path.read_bytes() for build, path in packages.items()}, 'the same commit gives the same bytes')
        for line in (ROOT / 'dist/SHA256SUMS.txt').read_text().splitlines():
            digest, name = line.split('  ')
            self.assertEqual(digest, hashlib.sha256((ROOT / 'dist' / name).read_bytes()).hexdigest())

        manifest = Path(self.folder.name) / 'manifest.json'
        manifest.write_bytes((ROOT / 'manifest.json').read_bytes())
        for _ in range(2):  # Publishing again replaces, it does not repeat.
            self.script('update-manifest.py', '--manifest', manifest, '--changelog-file', self.notes, '--base-url', 'https://example.invalid/v')
        plugin = json.loads(manifest.read_text())[0]
        versions = plugin['versions']
        self.assertEqual(len({v['version'] for v in versions}), len(versions))
        for build, path in packages.items():
            published = next(v for v in versions if v['version'] == artifact_version(VERSION, build))
            self.assertEqual(published['checksum'], hashlib.md5(path.read_bytes()).hexdigest())
            self.assertEqual(published['sourceUrl'], 'https://example.invalid/v/' + path.name)

        old, new = (artifact_version(VERSION, build) for build in BUILDS)
        self.assertEqual(offered(versions, '10.11.9.0'), old)
        self.assertEqual(offered(versions, '12.0.0.0'), new)
        self.assertEqual(offered(versions, '12.0.0.0', old), new, 'a server upgrade brings its own build')
        self.assertIsNone(offered(versions, '12.0.0.0', new))
        current = [v for v in versions if v['version'] in (old, new)]
        self.assertIsNone(offered(current, '10.11.8.0'), 'an older server cannot load it')

    def test_project_references_match_the_oldest_servers(self):
        project = (ROOT / 'Jellyfin.Plugin.JellySeeSettings/Jellyfin.Plugin.JellySeeSettings.csproj').read_text()
        references = re.findall(r'Include="Jellyfin\.Controller" Version="([\d.]+)"', project)
        self.assertEqual([v + '.0' for v in references], [build.abi for build in BUILDS])

    def test_release_revision_is_reserved(self):
        self.assertEqual(artifact_version('2.3.4.0', BUILDS[1]), '2.3.4.1')
        for invalid in ('1.0.0.1', '1.0.0', '1.0.0.65535', '65535.0.0.0'):
            with self.assertRaises(ValueError):
                artifact_version(invalid, BUILDS[1])

    def test_workflows_pin_every_action_and_release_only_tags(self):
        for workflow in (ROOT / '.github/workflows').glob('*.yml'):
            for action in re.findall(r'uses:\s*([^.\s]\S*)', workflow.read_text()):
                self.assertRegex(action, r'@[0-9a-f]{40}$')
        release = (ROOT / '.github/workflows/release.yml').read_text()
        self.assertNotIn('workflow_dispatch', release)
        self.assertIn('dotnet restore --locked-mode', release)
        self.assertIn('persist-credentials: false', release)


if __name__ == '__main__':
    unittest.main()
