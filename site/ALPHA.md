# Proto Database is in alpha

## Known bug: inactivity can delete your show

**Status: work in progress.**

Your show is stored in this browser's site data (`localStorage`) and nowhere else. Browsers clear site data on their own when a site goes unused:

- **Safari** deletes it after 7 days of Safari use without interacting with this site.
- **Chrome, Edge and Firefox** can delete it when disk space runs low, starting with the least recently used sites.

Clearing site data or closing a private window deletes it too. If it hits the browser's storage limit (about 5 MB), saving fails without a warning.

**Until this is fixed, save a file every time you stop working.**

## Save

1. **File → Save show file** (⌘S, or Ctrl+S on Windows). It downloads as a `.protodb.json` file.
2. Keep it somewhere backed up, like Dropbox or iCloud.

Each save downloads a new file, so keep the newest.

## Load

1. Save the show that's open. Loading a file or starting a new show replaces it.
2. **File → Open show file**, and pick your `.protodb.json` file.

If you loaded the wrong file, ⌘Z brings back the last show until you close the page.

## Share

Send someone the `.protodb.json` file, and they load it the same way.

Copies don't sync, so have one person edit at a time and pass the file back.
