import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('Google sign-in', () => {
  it('initializes the token client and requests consent', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id');
    const requestAccessToken = vi.fn();
    const initTokenClient = vi.fn(
      (_config: {
        client_id: string;
        callback: (response: { access_token?: string; error?: string }) => void;
        error_callback: (error: { type: string }) => void;
      }) => ({ requestAccessToken }),
    );
    vi.stubGlobal('window', { google: { accounts: { oauth2: { initTokenClient } } } });
    const { initGoogleAuth, requestSignIn } = await import('./drive');
    const onSignedIn = vi.fn();
    const onError = vi.fn();

    initGoogleAuth(onSignedIn, onError);
    requestSignIn();

    expect(requestAccessToken).toHaveBeenCalledWith({ prompt: 'consent' });
    const config = initTokenClient.mock.calls[0][0];
    expect(config.client_id).toBe('test-client-id');
    config.callback({ access_token: 'test-token' });
    expect(onSignedIn).toHaveBeenCalledWith('test-token');
    config.callback({ error: 'access_denied' });
    expect(onError).toHaveBeenCalledWith('Google sign-in failed: access_denied');
    config.error_callback({ type: 'popup_failed_to_open' });
    expect(onError).toHaveBeenCalledWith('Google sign-in failed: popup_failed_to_open');
  });

  it('reports missing configuration and an uninitialized client', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    const { initGoogleAuth, requestSignIn } = await import('./drive');

    expect(() => initGoogleAuth(vi.fn(), vi.fn())).toThrow('VITE_GOOGLE_CLIENT_ID is not configured.');
    expect(requestSignIn).toThrow('Google sign-in is not initialized.');
  });
});

describe('Drive requests', () => {
  it('sends the access token alongside request-specific headers', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id');
    const initTokenClient = vi.fn((config: { callback: (response: { access_token: string }) => void }) => {
      config.callback({ access_token: 'test-token' });
      return {};
    });
    vi.stubGlobal('window', { google: { accounts: { oauth2: { initTokenClient } } } });
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ version: '2' }) });
    vi.stubGlobal('fetch', fetch);
    const { initGoogleAuth, saveListFile } = await import('./drive');
    initGoogleAuth(vi.fn(), vi.fn());

    await saveListFile('file-id', { schemaVersion: 1, name: 'Movies', updatedAt: '', entries: [] });

    const headers = fetch.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer test-token');
    expect(headers.get('Content-Type')).toBe('application/json');
  });
});
