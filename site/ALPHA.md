# Proto Database is in alpha

## Known bug: inactivity can delete a show you haven't shared

**Status: work in progress.**

A show you haven't shared is stored in this browser's site data (`localStorage`) and nowhere else. Browsers clear site data on their own when a site goes unused:

- **Safari** deletes it after 7 days of Safari use without interacting with this site.
- **Chrome, Edge and Firefox** can delete it when disk space runs low, starting with the least recently used sites.

Clearing site data or closing a private window deletes it too. If it hits the browser's storage limit (about 5 MB), saving fails without a warning.

**Shared shows are stored online**, so this doesn't delete them. It can delete changes you made offline that haven't synced yet.

**Until this is fixed, save a file every time you stop working.** Or share the show to store it online: sign in, then **File → Shows… → Share this device's show**. You don't have to invite anyone.

## Save

1. **File → Save show file** (⌘S, or Ctrl+S on Windows). It downloads a `.protodb.json` file of whichever show is open.
2. Keep it somewhere backed up, like Dropbox or iCloud.

Each save downloads a new file, so keep the newest. Save shared shows too: deleting one is permanent, and there are no backups yet.

## Load

1. Save the unshared show on this device. Loading a file or starting a new show replaces it. Shared shows aren't affected.
2. **File → Open show file**, and pick your `.protodb.json` file.

## Share

- **To work on it together:** share the show as above, then invite people by email from **File → Members…**. Everyone edits the same show.
- **To hand off a copy:** send the `.protodb.json` file. Copies don't sync.
