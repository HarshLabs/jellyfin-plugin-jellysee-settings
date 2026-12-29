# JellySee dashboard design

The page has one job: show what the admin has set for a person, and make changing it easy.
The eye should land on the person, then on what is set for them, then on what is locked.
If a change makes two things on the screen compete, remove one.

## One focus

1. The person or group is the page heading. On a wide page the list beside it chooses who; on a narrow page the name opens that list as a sheet.
   "JellySee settings" is a quiet label above three tabs: People, Devices and Plugin.
2. The one raised block lists what is already set, locks first: "Only for Lily", then "From the Kids profile", then "Same for everyone".
   The heading says where a rule comes from, so a row only says Locked or Default. Never write "Locked by Everyone".
3. "Lily chooses these" follows as a plain list of common settings. Show all opens the full catalogue by category.
   Rows and categories keep the order of JellySee's own Settings everywhere on the page (`appOrder` in `model.js`). Give a new setting its place there.
4. Rare controls stay out of the way: More, and the profile of new users (only when profiles exist).

## People and Seerr

The people list runs Everyone, Profiles, People. Each row has a face, a name and one line saying what is special about that person.
Turned-off accounts come last. Find opens a field in the list; it never takes space until asked for.
Under the search sits one switch: Jellyfin or Seerr. It works the same for everyone, a profile and a person, and stays put when the person changes.
The Seerr side starts with Seerr access, already open. Never put Seerr back on a tab of its own: people look for it on the person.
Search covers both sides and offers the other one when the results are there.

The narrowest rule wins, so a change for everyone may not reach someone. The open row says who keeps what and offers "Use this for Lily too",
which removes that person's own rule. The save bar repeats it. Never let an admin find this out from a television.
Hiding Seerr keeps its address, so showing it again is one step.

A closed row is one button: name on the left, value on the right, state under the name. It holds no other control.
A small television, or a phone with a tablet, after the name says that only those devices have the setting. No icon means every device.
One row opens at a time, in place. It explains the setting, asks who decides with three described choices,
and shows the value only when there is one to set. Changing it never moves the row or the page.
Rows keep their section until saved, so nothing jumps while it is being edited.
A list with an order is dragged, never moved one press per place. The handle also takes arrow keys and, when selected, shows up and down for its own row.

## Type

One base size drives everything: 1rem, or at least 16px on touch screens. Never raise only the fields.

| Role | Size | Weight | Colour |
| --- | --- | --- | --- |
| Person | 2 | 600 | text |
| Dialog or other page heading | 1.5 | 600 | text |
| Section | 1.2 | 600 | text |
| Name and value set on this page | 1 | 600 | text |
| Name of an inherited or free setting | 1 | 400 | text |
| Its value | 1 | 400 | secondary |
| State and supporting facts | 0.875 | 400 | secondary |
| Locked | 0.875 | 600 | accent, with a lock |

A value is never larger or heavier than its name. A state is always smaller than its value.
Use the dashboard's Noto Sans, 1.5 line height for reading and 1.25 for headings. Keep prose within 72ch.

## Colour and controls

Use the dashboard palette variables with literal fallbacks for 10.11. Check dark and light.
Accent means locked, selected, focus or the main action. Warning and danger keep their meaning and always include words.
Text needs 4.5 to 1 contrast, focus and control edges 3 to 1. Check forced colours.
Targets are at least 44px. Use native radio buttons, selects and checkboxes. Hover styles apply only where a pointer can hover.
Use no decorative motion. Only the loading placeholders breathe, and not with reduced motion.
Never focus a select or text field from script on a touch screen. iPhone Safari opens its menu or keyboard.

## Loading and saving

page.html holds the first paint: the real title and tabs, with placeholders where the name, search and settings will land.
They use the page's own classes, so nothing moves when the settings arrive. A fast page never shows them.
After 8 seconds the page says it is taking longer and offers Reload. That message needs no script.
There is no review step. The bar says the change in words, for whom, and whether it includes you, then offers Discard and Save.
Several changes become a count with See changes, where each can be discarded alone.
After saving, the bar follows the devices: first that it waits for the device to confirm, then "Now on Lily's Apple TV", or that it waits until JellySee opens there. Undo stays beside it.
The server answers when a device reports, so there is no Refresh button and no timer asking again and again.
A dialog is only for a decision. Its title is the question and its button names the action, does it and saves. Never follow a dialog with another confirmation.
When two admins change the same thing, show You set and They set side by side with Keep mine and Keep theirs.
Saving keeps the page where it is and turns the bar into "Saving…". Never swap the page for a line of text.
Edit the first paint in `scripts/shell.mjs` and run it, not in page.html.

## Words

Write to a parent, not an engineer. The three choices are Their choice, Default and Locked, with the same names everywhere.
Say what happens: "Lily starts with your value and can change it."
Long values are shortened in a closed row (3 rows, Varies by device) and shown in full when open.
Use separate sentences or space between facts. Avoid badges and decorative punctuation.

## Layout

Cap the page at 80rem and the settings column at 46rem, so a value stays close to its name.
Query the container, not the screen. At 50rem or less the people list becomes the sheet behind the name.
At 42rem or less the raised block runs edge to edge and all names share the page's left edge.
At 17rem or less, or very large text, the value moves under the name.
The save bar is last in normal flow and sticks above the safe area. Long dialogs fill a phone screen and pin their actions; short questions stay small.
Devices shows one line per device, problems first.

## Checks

Run `node --test scripts/*.test.mjs`. Look at the page in Safari's engine with touch on, as well as in Chrome.
`node scripts/preview.mjs 8794` serves the page with sample people; its first lines list the states it can show.
Without touch the sizes differ, which once hid a page with no hierarchy. Try menus in Safari on an iPhone simulator:
Safari's engine on a Mac does not open them by itself. Check 320 through 1920px, landscape,
200% text, long names, both palettes, keyboard, forced colours, dialogs and unsaved changes.
