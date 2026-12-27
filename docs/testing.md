# What was tested

The checks below ran in December 2026 on two throwaway servers made for this plugin, with the official Jellyfin images 10.11.9 and 12.4, an administrator and ordinary accounts. No other media server was involved. Numbers are HTTP status codes from the real server.

## Life of the plugin on a server

| Check | 10.11.9 | 12.4.0 |
| --- | --- | --- |
| First Me for Mia and Robin | 200, 200 neverSaved | 200, 200 neverSaved |
| First Document, ETag and body tag | 200 | 200 |
| PUT without If-Match, valid PUT, stale PUT | 428, 200, 412 | 428, 200, 412 |
| Both Me after save, then known hash | 200, 200, 200 unchanged | 200, 200, 200 unchanged |
| Applied, PATCH one personal rule | 204, 200 | 204, 200 |
| Mia’s new hash, Robin’s previous hash | 200 changed, 200 equal | 200 changed, 200 equal |
| GetUtcTime as ordinary user | 200 | 200 |
| Missing platform, unknown platform, old contract | 400, 200 ios, 200 | 400, 200 ios, 200 |
| Server restart, instance and hash | 200 both equal | 200 both equal |
| Disable, immediate Me, Me after restart | 204, 200, 404 | 204, 200, 404 |
| Enable, restart, Me | 204, 200 | 204, 200 |
| DELETE installed plugin | 204 | 204 |
| Me after OnUninstalling, before restart | 200 released | 200 released |
| Me after uninstall restart | 404 | 404 |
| Uninstall note after the restart: opens its own person’s locks, another person’s | yes, no | yes, no |
| The same note after Resume | opens nothing | opens nothing |
| Reinstall and restart, same XML identity | 200 released | 200 released |
| Resume, Me with pre-uninstall hash | 200, 200 equal | 200, 200 equal |
| Move entire policy directory away, Me and Document | 503, 503 | 503, 503 |
| Restart still missing, then put directory back | 503, 200 equal | 503, 200 equal |
| Read-only directory, attempted PUT | 507 store_write_failed | 507 store_write_failed |
| Unchanged tag and hash, write permission restored | both equal, PUT 200 | both equal, PUT 200 |
| Oversized report, oversized document | 413, 413 | 413, 413 |
| POST Restore for review | 200 | 200 |
| Jellyfin user policy via dashboard browser, verified by fresh GET | 204, 200 | 204, 200 |

Jellyfin 10.11 removes folders directly below `plugins` that are not plugins, so the settings live in `plugins/configurations/JellySeeSettings`.

## Who may do what

Each cell is the same on both servers.

| Method and route under /JellySee/Settings/v1 | Anonymous | Ordinary | API key | Admin |
| --- | ---: | ---: | ---: | ---: |
| GET Me | 401 | 200 | 400 | 200 |
| POST Me/Applied | 401 | 204 | 400 | 204 |
| GET Admin/Document | 401 | 403 | 200 | 200 |
| PUT Admin/Document | 401 | 403 | 200 | 200 |
| PATCH Admin/Document | 401 | 403 | 200 | 200 |
| GET Admin/Catalog | 401 | 403 | 200 | 200 |
| GET Admin/Preview | 401 | 403 | 200 | 200 |
| GET Admin/Devices | 401 | 403 | 200 | 200 |
| GET Admin/Backup | 401 | 403 | 200 | 200 |
| POST Admin/Backup/Restore | 401 | 403 | 200 | 200 |
| POST Admin/Release | 401 | 403 | 200 | 200 |

An access schedule that blocks a person now does not stop their app from asking for its settings. Disabling or deleting the person does. Deleting also removes their devices and settings.

## Live changes

With three devices connected, only the JellySee device of the person whose settings changed got a hint. Another client of the same person and another person's JellySee got none. The hint says only that something changed. The app then asks, signed in, for its own settings.

## With the JellySee apps

| Check | Result |
| --- | --- |
| Save on the page, apps open and untouched | Change visible within about 2 seconds on all three |
| Locked Home layout, locks and an editable default | Applied. The person's own choice for the default survived a relaunch |
| Automatic Seerr sign-in | Signed in on all three, no password typed |
| 8 Mbps limit, 20 Mbps and 3 Mbps films | Converted at 8 Mbps, and direct play |
| Limit with video conversion forbidden | The film still plays, unconverted |
| Server off, app relaunched | Locks hold. iPhone and iPad recover by themselves, Apple TV after picking the profile |
| Uninstall from the dashboard, restart, reinstall, Resume | Released before the restart, stays released, then managed again |
| Release one device | Only that device is released |
| Two people on one Apple TV | Neither sees the other's locks |

### When the plugin goes away

Checked with Jellyfin 12.4, on a real Apple TV as an ordinary person and on an iPad simulator as an administrator.

| Check | Apple TV | iPad |
| --- | --- | --- |
| App closed (iPad: in the background) during the uninstall and the restart, then opened | Unlocked, no message | Unlocked, no message |
| Plugin disabled instead | One alert with the earliest unlock date | The same |
| Plugin disabled while a film plays | The film plays on. The alert comes after the player closes | Not run |
| Later | No second alert after a relaunch. Settings shows the date and Unlock Now | No second alert on return. The same in Settings |
| Unlock Now | A code. Refused when an ordinary person approves it, unlocked when an administrator does | Unlocked with one tap |
| Plugin enabled again | Its settings apply again | The same |
| Reinstalled and resumed before the app had reconnected | Its settings apply again when it reconnects | The same |

On the iPad the app stayed in memory, so it may have unlocked before the restart. Only the Apple TV run, with the app ended, proves the note on a device. One tap for an administrator on Apple TV has a simulator test only.

## The settings page

Checked in Chrome and in Safari's engine with touch, from 320 to 1920 points wide, dark and light, and with text at 200%: nothing scrolls sideways, no control is smaller than 44 points, and a real conflict between two administrators can be resolved on a phone. Firefox was not tried.

## Not tested

Windows servers (the automated tests do run on Windows), reverse proxies, power loss and a full disk.

## Repeating it

`./build.sh` runs everything that needs no server. The checks against a server use `scripts/server-proof.sh <1011|12> <mode>`, with the address of a disposable Docker host in `.lab/host.env`. They need the containers named in `scripts/lab.py`, change people's settings there, restart the server and uninstall the plugin. Never point them at a server that anyone uses.

| Mode | What it does |
| --- | --- |
| `deploy` | Installs the zip from `dist/` |
| `quick` | Routes, permissions, conflicts, hashes and hints |
| `revision` | Adds device rows, the device limit and Seerr for a person, a profile and everyone |
| `full` | Adds restart, disable, uninstall, reinstall and lost files |
| `fresh` | The first save, on `12` only |
| `catalogue` | Installs from a plugin repository, the way an administrator does |
