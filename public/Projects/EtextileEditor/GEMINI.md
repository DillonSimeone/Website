# Etextile Editor - AI Maintenance Instructions

## IMPORTANT: Keep the Offline App Downloader Manifest Up to Date!
`File → Download App` builds a single self-contained offline HTML file (`EtextileEditor_Offline.html`) by fetching and inlining all stylesheet and JavaScript files listed in `APP_BUNDLE_MANIFEST` inside `js/exporters.js`.

Whenever you **add, rename, or remove** any `.css` or `.js` file in this folder:
1. Update `APP_BUNDLE_MANIFEST` in `js/exporters.js` (preserving exact `<script defer>` load order!).
2. Keep `<link rel="stylesheet" href="style.css" />` and `<script defer src="js/...">` tags in `index.html` in sync with `APP_BUNDLE_MANIFEST`.
3. Never rely on external CDN URLs or un-inlined assets so the downloaded single-file app works 100% offline.
