# Aftercredits

A local-first movie list app built with Svelte 5, Tailwind CSS 4, and Vite Plus.

## Get started

Use Node.js 22.18+ (or 24.11+) and npm:

```sh
npm install
npm run dev
```

Open the displayed local URL. Add a TMDB v3 API key in **Settings & API keys** to search movies. Alternatively, set `VITE_TMDB_API_KEY` before starting or building the app. Vite embeds `VITE_` variables in the client bundle, so these values are public; use an appropriately restricted key. The key entered in Settings is stored in the browser's local storage.

## Google Drive

Drive is optional. To use it, enable the Google Drive API in a Google Cloud project, configure the OAuth consent screen, and create a **Web application** OAuth client. Add the app's exact origin (for example `http://localhost:5173`) to its authorized JavaScript origins. If the consent screen is in testing mode, add each participant as a test user. Enter the client ID in Settings or set `VITE_GOOGLE_CLIENT_ID` at build time. Do not use a client secret in this browser app.

Connect Drive, then use **Save to Drive** to create or update a JSON file for the selected list. The Drive menu opens previously saved lists. Local changes are not automatically uploaded: save after editing, and open the latest Drive copy before editing with others. The last save wins; simultaneous edits are not merged. Removing a local list does not delete its Drive file.

**Share** saves the list, grants anyone with the link permission to edit the Drive file, and copies an app link. Recipients need the app, a Google account, and the same configured OAuth client ID; they can open the link, mark movies watched, and save their changes to Drive. Treat the link as public and manage or revoke its access in Google Drive. Google Workspace policies may prevent public link sharing. The app requests the full Drive scope to open shared files directly, so Google will ask for access to all Drive files; use a trusted deployment and account.

## Using lists

Create multiple lists from the sidebar. Search TMDB and add a film as a new entry or to an existing group. New group members are inserted by release year where available. In the collection, use the group menu to move films together or separate them, and arrows to change their order. A random pick gives each unwatched movie one ticket; when a group is selected, its first unwatched movie is picked. Mark it watched to advance the group. Watched status can be undone.

```sh
npm run build
npm run preview
npm test
```

This product uses the TMDB API but is not endorsed or certified by TMDB.
