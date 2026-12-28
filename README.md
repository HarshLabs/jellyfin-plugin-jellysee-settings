# JellySee Settings

Set up [JellySee](https://apps.apple.com/app/id6748783768) for everyone on your Jellyfin server. Choose a default or a lock for each setting, for everyone, for a profile or for one person, and turn Seerr on or off. People get their settings when they sign in, on iPhone, iPad and Apple TV, and an open app gets each change within seconds.

![Settings for everyone on the server](docs/screens/everyone.png)

## Requirements

- Jellyfin 10.11.9 or later, or Jellyfin 12
- JellySee 4.4 or later. Earlier versions ignore these settings.

## Install

**From JellySee on Apple TV:** Settings, Jellyfin, Plugins, then JellySee Settings.

**From the Jellyfin dashboard:**

1. Open **Plugins**, then **Manage Repositories**, and add
   `https://raw.githubusercontent.com/HarshLabs/jellyfin-plugin-jellysee-settings/main/manifest.json`
2. Install **JellySee Settings** from the catalogue.
3. Restart Jellyfin and open **JellySee** in the dashboard menu.

Jellyfin picks the right build for your server and keeps it up to date. The page is in English.

## Use

Start empty or choose a template.

![One person's settings](docs/screens/person.png)

- **People** starts with Everyone. Pick a person or profile from the list, or from the heading on a narrow screen. The first block lists what is already set, locks first: **Only for** that person, then their profile, then **Same for everyone**. The settings people choose themselves follow. Under the search, **Jellyfin** and **Seerr** switch between the two groups of settings. **Find a setting** searches both, and **Show all** lists every setting by category.
- Tap a setting to open it. Choose **Their choice**, **Default** or **Locked**, then the value. **Same as Everyone** or **Same as** a profile follows that rule and shows what it is right now. For Home Layout and Discover Layout, choose **Edit rows**, drag the rows into order and uncheck the ones to hide. **Apply this default again** appears where it can be used.
- The bar at the bottom says what will change and for whom. Press **Save** once. It then shows when open devices have the change, and offers **Undo**.
- The narrowest rule wins: a person, then their profile, then Everyone. When a change for Everyone does not reach someone, the setting names that person and offers **Use this for** them **too**, which removes their own rule.
- Open **More** for copying, lock exceptions, Jellyfin permissions, Preview and to stop managing a person. **Invite someone** is under the people list. Backup is in **Plugin**.
- Everyone supplies the starting rules. Choose **No profile** to use Everyone’s rules directly. A shared profile can override them. Each person can override either layer. A person without an entry uses the current new-user profile. Administrators participate too.
- **Their choice** frees a setting. **Default** leaves existing choices intact. **Locked** prevents changes in JellySee. Check exceptions to keep them editable under lock-all. Lock-all for a profile or person also covers what is set more widely: a default for Everyone is locked there at its value. Future settings follow lock-all, subject to accessibility, permission and quality exceptions.
- **Preview** shows saved settings by category for the selected device. Expand **Their choice** for settings people control. In the list of changes, values read as **On, locked** or **On by default**.
- A bitrate ceiling allows lower choices. Some files need conversion. If Jellyfin forbids conversion, the app may have to ignore the ceiling. Original Live TV streams and existing downloads are unaffected.
- The separate Jellyfin permissions dialog applies to every Jellyfin app. It saves at once, not with the plugin's draft, and the way Jellyfin's own user page does: it reads the person's permissions, changes the conversion and bitrate fields and sends all of them back. Jellyfin has no way to change one field, so don't edit the same person's permissions in two places at the same moment. Jellyfin also leaves the lyrics permission out when it is read, so saving on either page turns it off for a person who got it through the API.
- **Seerr** sets the starting address and optional Quick Connect sign-in for Everyone. Choose a profile or person first to set it only for them. Hiding Seerr in JellySee keeps its address and leaves the Seerr account active. Anyone can disconnect. Invite codes contain the server address only. A local network address works only where reachable.

## Removal and recovery

Uninstall from the Jellyfin dashboard at any time, while the plugin is on. Nobody has to do anything.

- Devices that are on unlock within seconds, before the restart.
- Devices that are off unlock the next time they open JellySee. The plugin leaves a note for each person in Jellyfin’s own database, under their display preferences for the client `JellySeeSettings`. People can write their own preferences, so the note carries a word that only the plugin knew. Each managed device already holds its hash.
- After a reinstall, management stays off until you press **Resume managing**. The next managed answer has a new hash, so old notes open nothing. That also holds after restoring Jellyfin's database alone, or the plugin's files alone while the notes are still there. Restoring both from before the uninstall turns the clock back completely: uninstall and reinstall once more after that.

If the plugin disappears without an uninstall (disabled, removed by hand, or unable to load after an update), settings stay locked. JellySee then says so once on each device, with the earliest date the locks end by themselves, about 30 days later. An administrator can unlock a device at once from that message or in Settings: with one tap when signed in as an administrator, otherwise with a Quick Connect code. Uninstalling a plugin that is already disabled counts as this case, because Jellyfin does not run it. Enable it first. So does an uninstall that could not write its notes, and a device that missed the last eight uninstalls. If the plugin's folder was read-only during the uninstall, management is on again right after a reinstall.

On Windows, stop Jellyfin completely once after uninstalling, instead of only restarting it from the dashboard. Windows can keep the plugin's file locked during a restart from the dashboard.

**Stop managing** in **Plugin**, under **Management**, pauses everything and keeps the plugin and its settings.

Export a backup before maintenance. Jellyfin’s built-in backup omits the plugins folder. Preserve both files below relative to the Jellyfin plugins directory.

- `configurations/Jellyfin.Plugin.JellySeeSettings.xml` holds the installation identity and the ever-saved marker.
- `configurations/JellySeeSettings/policy.json` holds the policy. Keep its whole directory for the last ten saves and device reports.

Missing or unreadable settings after a save return 503. Use Restore or Import backup, review, then save. No backup is applied automatically. A newer format requires an updated plugin. A complete loss of the XML and policy is indistinguishable from a new installation. The app must retain locks on a never-saved response. Save failures return 507. Temp files are flushed before atomic replacement. Rename durability under sudden power loss depends on the filesystem.

## More

- [API](docs/api.md)
- [Design of the settings page](docs/design.md)
- [What was tested, and how to repeat it](docs/testing.md)
- [Building and releasing](docs/releasing.md)

The plugin makes no outbound requests, and nothing leaves your server. It keeps a list, on the server, of the JellySee devices that have the settings. Devices not used for 90 days leave the list, and the file at the next report. An exported backup can hold the names of removed people and of the administrator who saved last. [MIT license](LICENSE).
