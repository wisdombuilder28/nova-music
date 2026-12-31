# NOVA MUSIC storage-protection update

This update preserves the existing NOVA MUSIC interface and IndexedDB database name (`nova-music-db`). Deploy it to the same Vercel project and production domain to keep accessing the existing browser library.

## What's added
- Storage usage now reports estimated used and remaining origin quota accurately.
- Settings shows whether persistent browser storage is enabled.
- The Protect button requests persistent storage from the browser and reports the actual result.
- Backup downloads a ZIP containing every imported audio Blob and its song metadata.
- Restore accepts NOVA MUSIC backup ZIPs, verifies CRC32 checksums, checks the available browser quota estimate, then restores the library after confirmation.
- The service-worker cache version is bumped so the new backup module is available offline.

## Safe deployment
1. Keep the existing GitHub repository and Vercel project. Do not create a new project or change the production domain.
2. Replace the project files with the files in this ZIP, including the new `js/backup.js`.
3. Commit and push to the existing `main` branch. Let the existing Vercel project deploy it.
4. Open the same production URL in the same browser. Your current IndexedDB library should remain because the database name and website origin are unchanged.
5. Open Settings → Storage protection and tap Protect. Confirm whether the browser grants it.
6. Open Settings → Backup & Restore → Backup. Confirm the ZIP downloads and copy it to a separate device or cloud-storage location.
7. Only after the backup is stored separately should you consider deleting original audio files from the phone.

## Important limitations
- Browser persistent storage reduces automatic eviction risk but does not protect against clearing site data, browser resets, loss of the phone, or other data loss.
- Backups are uncompressed ZIP files. This implementation supports standard ZIP archives up to 4 GB and restores backups created by NOVA MUSIC; ZIP64 and compressed third-party ZIP files are not supported.
- Restore replaces the current NOVA MUSIC library in that browser after asking for confirmation.
