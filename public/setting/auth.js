import { EDITOR_API_BASE } from "../shared/config.js";

const ACCESS_TOKEN_KEY = "vocab-setting-oauth-token";
const PKCE_KEY = "vocab-setting-oauth-pkce";
const CLIENT_KEY = "vocab-setting-oauth-client";
// Only the explicit selection-page login uses this cross-tab recovery.
// OAuth state, client, callback URI and short expiry must all match.
const PKCE_RECOVERY_PREFIX = "vocab-selection-pkce-state:";
const PKCE_RECOVERY_TTL = 15 * 60 * 1000;

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function randomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

function redirectUri() {
  return location.origin + location.pathname;
}

function oauthOrigin() {
  return new URL(EDITOR_API_BASE, location.origin).origin;
}

function readStoredJson(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) || "null");
  } catch {
    storage.removeItem(key);
    return null;
  }
}

function clearAccessToken() {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
}

function storedAccessToken() {
  // Migrate a still-valid login from the former tab-only storage.
  for (const storage of [localStorage, sessionStorage]) {
    const record = readStoredJson(storage, ACCESS_TOKEN_KEY);
    const expiresAt = Number(record?.expiresAt);
    if (typeof record?.accessToken !== "string" || !record.accessToken ||
        !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      storage.removeItem(ACCESS_TOKEN_KEY);
      continue;
    }
    if (storage === sessionStorage) {
      localStorage.setItem(ACCESS_TOKEN_KEY, JSON.stringify(record));
    }
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    return record.accessToken;
  }
  return null;
}

async function registerClient() {
  const callback = redirectUri();
  const existing = readStoredJson(localStorage, CLIENT_KEY);
  if (existing?.clientId && existing.redirectUri === callback) return existing.clientId;

  const response = await fetch(oauthOrigin() + "/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      redirect_uris: [callback],
      token_endpoint_auth_method: "none",
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.client_id) {
    throw new Error(body.error_description || body.error || "認証クライアントを登録できませんでした");
  }
  localStorage.setItem(
    CLIENT_KEY,
    JSON.stringify({ clientId: body.client_id, redirectUri: callback })
  );
  return body.client_id;
}

function authRequired(message = "ログインが必要です。") {
  return Object.assign(new Error(message), { code: "editor_auth_required" });
}
function clearSelectionCallback() {
  const params = new URLSearchParams(location.search);
  const keys = ["code", "state", "error", "error_description", "error_uri"];
  if (!keys.some(k => params.has(k))) return;
  for (const k of keys) params.delete(k);
  const query = params.toString();
  history.replaceState(null, "", redirectUri() + (query ? "?" + query : "") + (location.hash || ""));
}
function clearSelectionPending(state) {
  if (!state) return;
  try {
    const pending = readStoredJson(sessionStorage, PKCE_KEY);
    if (pending?.state === state) sessionStorage.removeItem(PKCE_KEY);
  } catch {}
  try { localStorage.removeItem(PKCE_RECOVERY_PREFIX + state); } catch {}
}
function saveSelectionPending(pending) {
  // The owner token already lives in this same origin. Keep only a
  // short-lived, state-keyed verifier, never an API key or OAuth code.
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(PKCE_RECOVERY_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const record = readStoredJson(localStorage, key);
      if (!Number.isFinite(record?.expiresAt) || record.expiresAt <= Date.now()) localStorage.removeItem(key);
    }
    localStorage.setItem(PKCE_RECOVERY_PREFIX + pending.state, JSON.stringify(pending));
    return true;
  } catch { return false; /* the original per-tab PKCE remains the primary path */ }
}
function selectionPending(state) {
  if (!state) return null;
  // A legacy in-flight callback may still be completed in its original
  // tab; the fallback is never accepted without the exact URI and expiry.
  const tab = readStoredJson(sessionStorage, PKCE_KEY);
  if (tab?.state === state && tab.verifier && tab.clientId &&
      (!tab.redirectUri || tab.redirectUri === redirectUri()) &&
      (!tab.expiresAt || tab.expiresAt > Date.now())) return tab;
  const record = readStoredJson(localStorage, PKCE_RECOVERY_PREFIX + state);
  if (record?.state === state && record.verifier && record.clientId &&
      record.redirectUri === redirectUri() && Number.isFinite(record.expiresAt) &&
      record.expiresAt > Date.now()) return record;
  return null;
}

async function beginAuthorization(selectionRecovery = false) {
  const clientId = await registerClient();
  const verifier = randomToken(48);
  const state = randomToken(24);
  if (selectionRecovery) {
    const old = readStoredJson(sessionStorage, PKCE_KEY);
    if (old?.state) clearSelectionPending(old.state);
    const pending = { verifier, state, clientId, redirectUri: redirectUri(), expiresAt: Date.now() + PKCE_RECOVERY_TTL };
    let tabSaved = false;
    try { sessionStorage.setItem(PKCE_KEY, JSON.stringify(pending)); tabSaved = true; } catch {}
    const fallbackSaved = saveSelectionPending(pending);
    if (!tabSaved && !fallbackSaved)
      throw authRequired("このブラウザには認証状態を一時保存できません。保存設定を確認してください。");
  } else {
    sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, clientId }));
  }

  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri(),
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
    scope: "vocab:read vocab:write",
    state,
  });
  location.assign(oauthOrigin() + "/oauth/authorize?" + params);
  return new Promise(() => {});
}

async function exchangeCallback(code, state) {
  const pending = readStoredJson(sessionStorage, PKCE_KEY);
  if (!pending?.verifier || !pending.clientId || !state || state !== pending.state) {
    throw new Error("認証状態を確認できません。編集ページを開き直してください");
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: pending.clientId,
    redirect_uri: redirectUri(),
    code_verifier: pending.verifier,
  });
  const response = await fetch(oauthOrigin() + "/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const token = await response.json().catch(() => ({}));
  if (!response.ok || !token.access_token) {
    throw new Error(token.error_description || token.error || "認証トークンを取得できませんでした");
  }

  sessionStorage.removeItem(PKCE_KEY);
  localStorage.setItem(
    ACCESS_TOKEN_KEY,
    JSON.stringify({
      accessToken: token.access_token,
      expiresAt: Date.now() + Number(token.expires_in || 3600) * 1000,
    })
  );
  history.replaceState(null, "", redirectUri());
  return token.access_token;
}

async function exchangeSelectionCallback(code, state) {
  const pending = selectionPending(state);
  if (!pending) {
    clearSelectionPending(state);
    clearSelectionCallback();
    throw authRequired("認証の続きが見つかりません。もう一度ログインしてください。");
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: pending.clientId,
    redirect_uri: redirectUri(),
    code_verifier: pending.verifier,
  });
  try {
    const response = await fetch(oauthOrigin() + "/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    const token = await response.json().catch(() => ({}));
    if (!response.ok || !token.access_token)
      throw authRequired("ログインを完了できませんでした。もう一度ログインしてください。");
    localStorage.setItem(ACCESS_TOKEN_KEY, JSON.stringify({
      accessToken: token.access_token,
      expiresAt: Date.now() + Number(token.expires_in || 3600) * 1000,
    }));
    return token.access_token;
  } catch (error) {
    if (error?.code === "editor_auth_required") throw error;
    throw authRequired("認証サーバーとの通信または保存に失敗しました。もう一度ログインしてください。");
  } finally {
    // Authorization codes are one-use. A failed exchange also clears the
    // stale URL/verifier, making the next explicit login a fresh flow.
    clearSelectionPending(state);
    clearSelectionCallback();
  }
}

export async function startEditorLogin() {
  const params = new URLSearchParams(location.search);
  clearSelectionPending(params.get("state"));
  clearSelectionCallback();
  return beginAuthorization(true);
}

async function accessToken(autoAuthorize = true) {
  if (!EDITOR_API_BASE) return null;

  const existing = storedAccessToken();
  const params = new URLSearchParams(location.search);
  if (existing) {
    if (!autoAuthorize && (params.has("code") || params.has("error"))) {
      clearSelectionPending(params.get("state"));
      clearSelectionCallback();
    }
    return existing;
  }

  const oauthError = params.get("error");
  if (oauthError) {
    if (!autoAuthorize) {
      clearSelectionPending(params.get("state"));
      clearSelectionCallback();
      throw authRequired("ログインが中断されました。もう一度ログインできます。");
    }
    throw new Error(params.get("error_description") || oauthError);
  }
  const code = params.get("code");
  if (code) return autoAuthorize ? exchangeCallback(code, params.get("state")) : exchangeSelectionCallback(code, params.get("state"));

  if (!autoAuthorize) throw authRequired();
  return beginAuthorization();
}

let pendingAccessToken = null;
function sharedAccessToken(autoAuthorize) {
  if (!pendingAccessToken) {
    pendingAccessToken = accessToken(autoAuthorize).finally(() => { pendingAccessToken = null; });
  }
  return pendingAccessToken;
}

export async function editorFetch(input, init = {}, { autoAuthorize = true } = {}) {
  if (!EDITOR_API_BASE) return fetch(input, init);

  const token = await sharedAccessToken(autoAuthorize);
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", "Bearer " + token);
  const response = await fetch(input, { ...init, headers });

  if (response.status === 401) {
    // A late response for an older token must not erase a newer login.
    if (storedAccessToken() === token) clearAccessToken();
    if (!autoAuthorize) throw authRequired("認証の有効期限が切れました。もう一度ログインしてください。");
    return editorFetch(input, init);
  }
  return response;
}
