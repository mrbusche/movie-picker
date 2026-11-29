const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const SCOPE = "https://www.googleapis.com/auth/drive";

export function signIn(clientId) {
  return new Promise((resolve, reject) => {
    if (!clientId) return reject(new Error("Add your Google client ID in Settings first."));
    if (!window.google?.accounts?.oauth2) return reject(new Error("Google sign-in is unavailable. Check your connection and try again."));
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (response) => response.error ? reject(new Error(response.error_description || response.error)) : resolve(response.access_token),
      error_callback: () => reject(new Error("Google sign-in was cancelled or blocked.")),
    });
    client.requestAccessToken();
  });
}

async function request(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { Authorization: ["Bearer", token].join(" "), ...options.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error?.message || `Google Drive request failed (${response.status}).`);
  }
  return response.status === 204 ? null : response.json();
}

export async function listFiles(token) {
  const query = encodeURIComponent("trashed = false and mimeType = 'application/json' and appProperties has { key='aftercredits' and value='list' }");
  let pageToken = "";
  const files = [];
  do {
    const page = await request(`${API}/files?q=${query}&fields=nextPageToken,files(id,name,modifiedTime)&pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`, token);
    files.push(...page.files);
    pageToken = page.nextPageToken || "";
  } while (pageToken);
  return files;
}

export async function openFile(token, id) {
  return request(`${API}/files/${encodeURIComponent(id)}?alt=media`, token);
}

export async function saveFile(token, list) {
  const content = JSON.stringify({ version: 1, name: list.name, entries: list.entries }, null, 2);
  if (list.driveId) {
    await request(`${UPLOAD}/files/${encodeURIComponent(list.driveId)}?uploadType=media`, token, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: content,
    });
    return list.driveId;
  }
  const boundary = "aftercredits_boundary";
  const metadata = JSON.stringify({ name: `${list.name}.json`, mimeType: "application/json", appProperties: { aftercredits: "list" } });
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
  const file = await request(`${UPLOAD}/files?uploadType=multipart&fields=id`, token, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  return file.id;
}

export async function shareFile(token, id) {
  await request(`${API}/files/${encodeURIComponent(id)}/permissions`, token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "anyone", role: "writer" }),
  });
}
