# NOVA MUSIC

A minimalist, local-audio music player built as an installable PWA.

## Run locally
Because this project uses JavaScript modules and a service worker, serve it over HTTP rather than opening `index.html` directly.

- In SPCK/Acode, use the built-in preview/server if it serves the project over HTTP.
- Or deploy the folder to Vercel as a static site.

## Deploy to Vercel
1. Extract the ZIP.
2. Upload the project to a GitHub repository.
3. Import the repository into Vercel.
4. Use the default settings. No build command or backend is required.
5. Open the HTTPS deployment in Chrome on Android.
6. Import audio files, then use Chrome's menu to install/add to home screen.

## Current MVP
- Import local audio files and copy them into IndexedDB.
- Library list, search, name/date sorting.
- Favourites and recently played.
- Playback, seek, previous/next, shuffle and repeat.
- Basic Media Session lock-screen controls where supported.
- PWA shell caching and storage usage display.
- Persistent-storage permission status and an explicit protection request.
- Full music-library backup to a portable ZIP archive (includes the audio data and library metadata).
- Restore a NOVA MUSIC ZIP backup with integrity checks before replacing the current library.

## Known limitations in this first build
- Embedded artwork and manual artwork selection are not implemented yet.
- Artist tags are not parsed; filenames are used as track titles.
- Background playback and lock-screen controls vary by Android browser/device and need real-device testing.
- Browser storage can be cleared by the user or browser. Requesting persistent storage reduces eviction risk but is not a backup.
- Use Settings → Backup & Restore to download a ZIP containing the actual audio files and song metadata. Copy that ZIP to a separate device or cloud-storage location before deleting originals.
- Restore accepts NOVA MUSIC backup ZIPs created by this app. Restore replaces the library in the current browser after confirmation.
- The portable backup format uses uncompressed ZIP entries and currently supports standard ZIP archives up to 4 GB (ZIP64 and compressed third-party ZIP files are not supported).
- Import uses the browser file picker; a PWA cannot freely scan the device's music folders.

## Data model
- `songs`: metadata, favourite flag, last-played timestamp, play count and duration.
- `audioFiles`: imported audio Blob.
- `settings`: reserved for future preferences.

Recently played is derived from `lastPlayed` on each song. The playback queue is temporary in-memory state, not a playlist feature.
