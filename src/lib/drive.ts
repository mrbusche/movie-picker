import type { DriveListMeta, MovieListDocument } from './types';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const APP_PROP = "appProperties has { key='app' and value='svelte-movie-tracker' }";

let accessToken: string | null = null;
let tokenClient: any = null;

export function initGoogleAuth(onSignedIn: (token: string) => void, onError: (message: string) => void) {
  if (!CLIENT_ID) throw new Error('VITE_GOOGLE_CLIENT_ID is not configured.');
  tokenClient = (window as any).google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID,
    scope: SCOPE,
    callback: (resp: any) => {
      if (resp.error) {
        console.error('OAuth error:', resp);
        onError(`Google sign-in failed: ${resp.error}`);
        return;
      }
      accessToken = resp.access_token;
      onSignedIn(resp.access_token);
    },
    error_callback: (error: { type: string }) => {
      console.error('Google sign-in error:', error);
      onError(`Google sign-in failed: ${error.type}`);
    },
  });
}

export function requestSignIn() {
  if (!tokenClient) throw new Error('Google sign-in is not initialized.');
  tokenClient.requestAccessToken({ prompt: 'consent' });
}

async function driveFetch(url: string, init: RequestInit = {}) {
  if (!accessToken) throw new Error('Not authenticated with Google Drive');
  const headers = new Headers(init.headers);
  if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, {
    ...init,
    headers,
  });
  if (!res.ok) throw new Error(`Drive API error (${res.status}): ${await res.text()}`);
  return res;
}

/** List all movie lists created by this app */
export async function listUserLists(): Promise<DriveListMeta[]> {
  const q = encodeURIComponent(`${APP_PROP} and trashed = false`);
  const fields = encodeURIComponent('files(id,name,capabilities(canEdit),shared)');
  const res = await driveFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=modifiedTime desc`);
  const data = await res.json();
  return (data.files ?? []).map((f: any) => ({
    fileId: f.id,
    name: f.name.replace(/\.json$/, ''),
    canEdit: Boolean(f.capabilities?.canEdit),
    isShared: Boolean(f.shared),
  }));
}

export async function getRemoteVersion(fileId: string): Promise<string> {
  const res = await driveFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=version`);
  const data = await res.json();
  return String(data.version ?? '0');
}

export async function loadListFile(fileId: string): Promise<{ meta: DriveListMeta; doc: MovieListDocument }> {
  const metaRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,capabilities(canEdit),shared,version`,
  );
  const metaJson = await metaRes.json();

  const contentRes = await driveFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
  const doc: MovieListDocument = await contentRes.json();

  return {
    meta: {
      fileId: metaJson.id,
      name: doc.name || metaJson.name.replace(/\.json$/, ''),
      canEdit: Boolean(metaJson.capabilities?.canEdit),
      isShared: Boolean(metaJson.shared),
      version: String(metaJson.version ?? '0'),
    },
    doc,
  };
}

export async function saveListFile(fileId: string, doc: MovieListDocument): Promise<string> {
  doc.updatedAt = new Date().toISOString();
  const res = await driveFetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&fields=version`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(doc, null, 2),
  });
  const updated = await res.json();
  return String(updated.version ?? '0');
}

/** Create a new JSON list file in Google Drive */
export async function createListFile(name: string): Promise<{ meta: DriveListMeta; doc: MovieListDocument }> {
  const doc: MovieListDocument = {
    schemaVersion: 1,
    name,
    updatedAt: new Date().toISOString(),
    entries: [],
  };

  const metadata = {
    name: `${name}.json`,
    mimeType: 'application/json',
    appProperties: { app: 'svelte-movie-tracker' },
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,capabilities(canEdit)',
    { method: 'POST', body: form },
  );
  const created = await res.json();

  return {
    meta: { fileId: created.id, name, canEdit: true, isShared: false },
    doc,
  };
}

/** Enable link sharing so others can open ?list=<fileId> and optionally mark watched */
export async function shareListFile(fileId: string, role: 'reader' | 'writer' = 'writer'): Promise<string> {
  await driveFetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, type: 'anyone' }),
  });
  return `${window.location.origin}${window.location.pathname}?list=${fileId}`;
}
