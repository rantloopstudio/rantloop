import { AwsClient } from 'aws4fetch';
import { decryptSecret, encryptSecret, maskSecret } from './lib/crypto';

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SECRET_KEY: string;
  CREDENTIAL_ENCRYPTION_KEY: string;
  GITHUB_TOKEN: string;
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  GITHUB_WORKFLOW: string;
  GITHUB_BRANCH: string;
  RENDER_CALLBACK_SECRET: string;
  B2_ENDPOINT: string;
  B2_REGION: string;
  B2_BUCKET_NAME: string;
  B2_KEY_ID: string;
  B2_APPLICATION_KEY: string;
  META_GRAPH_VERSION?: string;
}

type User = { id: string; email?: string };
type Credential = { user_id: string; provider: string; ciphertext: string; iv: string; masked_hint?: string | null };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error('Server configuration missing: ' + name);
  return value;
}

async function b2ObjectUrl(env: Env, key: string): Promise<URL> {
  const endpoint = required(env.B2_ENDPOINT, 'B2_ENDPOINT').replace(/\/+$/, '');
  const bucket = required(env.B2_BUCKET_NAME, 'B2_BUCKET_NAME');
  const parsed = new URL(endpoint);
  if (parsed.protocol !== 'https:') throw new Error('B2_ENDPOINT must use HTTPS.');
  const encodedKey = key.split('/').map((part) => encodeURIComponent(part)).join('/');
  return new URL(endpoint + '/' + encodeURIComponent(bucket) + '/' + encodedKey);
}

function b2Signer(env: Env): AwsClient {
  return new AwsClient({
    accessKeyId: required(env.B2_KEY_ID, 'B2_KEY_ID'),
    secretAccessKey: required(env.B2_APPLICATION_KEY, 'B2_APPLICATION_KEY'),
    service: 's3',
    region: required(env.B2_REGION, 'B2_REGION'),
  });
}

async function b2Fetch(env: Env, key: string, method: string, body?: ArrayBuffer | Uint8Array | string, contentType?: string): Promise<Response> {
  const url = await b2ObjectUrl(env, key);
  const headers: Record<string, string> = {};
  if (contentType) headers['Content-Type'] = contentType;
  const signed = await b2Signer(env).sign(url.toString(), {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
  return fetch(signed);
}

async function b2Put(env: Env, key: string, body: ArrayBuffer | Uint8Array | string, contentType: string): Promise<void> {
  const response = await b2Fetch(env, key, 'PUT', body, contentType);
  if (!response.ok) throw new Error('Backblaze B2 upload failed (' + response.status + '): ' + (await response.text()).slice(0, 300));
}

async function b2MultipartRequest(env: Env, key: string, method: string, query: Record<string, string>, body?: string | ArrayBuffer, contentType?: string): Promise<Response> {
  const target = await b2ObjectUrl(env, key);
  for (const [name, value] of Object.entries(query)) target.searchParams.set(name, value);
  const headers: Record<string, string> = {};
  if (contentType) headers['Content-Type'] = contentType;
  const signed = await b2Signer(env).sign(target.toString(), {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
  return fetch(signed);
}

function xmlValue(xml: string, tag: string): string {
  const match = xml.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'));
  return match ? match[1].replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'") : '';
}

function xmlEscape(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

async function b2Delete(env: Env, key: string): Promise<void> {
  const response = await b2Fetch(env, key, 'DELETE');
  if (!response.ok && response.status !== 404) {
    throw new Error('Backblaze B2 delete failed (' + response.status + '): ' + (await response.text()).slice(0, 300));
  }
}

async function b2ObjectExists(env: Env, key: string): Promise<boolean> {
  const response = await b2Fetch(env, key, 'HEAD');
  if (response.status === 404) return false;
  if (!response.ok) throw new Error('Backblaze B2 check failed (' + response.status + ').');
  return true;
}

async function db(env: Env, path: string, init: RequestInit = {}): Promise<any> {
  const key = required(env.SUPABASE_SECRET_KEY, 'SUPABASE_SECRET_KEY');
  const response = await fetch(required(env.SUPABASE_URL, 'SUPABASE_URL').replace(/\/$/, '') + '/rest/v1/' + path, {
    ...init,
    headers: {
      apikey: key,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const body = await response.text();
  if (!response.ok) throw new Error('Database request failed (' + response.status + '): ' + body.slice(0, 400));
  return body ? JSON.parse(body) : null;
}

async function authenticate(request: Request, env: Env): Promise<User> {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) throw new Error('Sign in is required.');
  const response = await fetch(required(env.SUPABASE_URL, 'SUPABASE_URL').replace(/\/$/, '') + '/auth/v1/user', {
    headers: { apikey: required(env.SUPABASE_PUBLISHABLE_KEY, 'SUPABASE_PUBLISHABLE_KEY'), Authorization: 'Bearer ' + token },
  });
  if (!response.ok) throw new Error('Your session is invalid or expired. Please sign in again.');
  return await response.json() as User;
}

async function readCredential(env: Env, userId: string, provider: string): Promise<string> {
  const rows = await db(env, 'provider_credentials?select=user_id,provider,ciphertext,iv&user_id=eq.' +
    encodeURIComponent(userId) + '&provider=eq.' + encodeURIComponent(provider));
  const row = rows?.[0] as Credential | undefined;
  if (!row) throw new Error('Connect ' + provider.replaceAll('_', ' ') + ' in Settings first.');
  return decryptSecret(row.ciphertext, row.iv, required(env.CREDENTIAL_ENCRYPTION_KEY, 'CREDENTIAL_ENCRYPTION_KEY'), userId + ':' + provider);
}

async function saveCredential(env: Env, userId: string, provider: string, secret: string): Promise<void> {
  const encrypted = await encryptSecret(secret, required(env.CREDENTIAL_ENCRYPTION_KEY, 'CREDENTIAL_ENCRYPTION_KEY'), userId + ':' + provider);
  await db(env, 'provider_credentials?on_conflict=user_id,provider', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      user_id: userId, provider, ciphertext: encrypted.ciphertext, iv: encrypted.iv,
      masked_hint: maskSecret(secret), status: 'unverified', last_tested_at: null,
    }),
  });
}


function base64UrlEncode(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function youtubeOAuthState(userId: string, secret: string): Promise<string> {
  const payload = base64UrlEncode(JSON.stringify({ sub: userId, iat: Date.now(), nonce: crypto.randomUUID() }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const encoded = btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return payload + '.' + encoded;
}
async function verifyYoutubeOAuthState(state: string, secret: string): Promise<string> {
  const parts = state.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error('Invalid YouTube connection state. Start again from Settings.');
  const [payload, signature] = parts;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const paddedSignature = signature.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - signature.length % 4) % 4);
  const signatureBytes = Uint8Array.from(atob(paddedSignature), (char) => char.charCodeAt(0));
  if (!await crypto.subtle.verify('HMAC', key, signatureBytes, new TextEncoder().encode(payload))) throw new Error('Invalid YouTube connection state. Start again from Settings.');
  const paddedPayload = payload.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - payload.length % 4) % 4);
  const data = JSON.parse(atob(paddedPayload));
  if (typeof data.sub !== 'string' || !data.sub || !Number.isFinite(data.iat) || Date.now() - data.iat > 600000 || data.iat > Date.now() + 60000) {
    throw new Error('YouTube connection expired. Start again from Settings.');
  }
  return data.sub;
}
async function startYoutubeOAuth(request: Request, env: Env, user: User, input: any): Promise<Response> {
  const clientId = String(input.client_id || '').trim();
  const clientSecret = String(input.client_secret || '').trim();
  if (!clientId.endsWith('.apps.googleusercontent.com') || !clientSecret) return json({ error: 'The Google OAuth JSON must contain client_id and client_secret.' }, 400);
  let existing: any = {};
  try { existing = parseCredentialJson(await readCredential(env, user.id, 'youtube'), 'YouTube'); } catch { /* first connection */ }
  const config = { client_id: clientId, client_secret: clientSecret, ...(existing.refresh_token ? { refresh_token: existing.refresh_token } : {}), privacy_status: existing.privacy_status || 'private', made_for_kids: existing.made_for_kids === true };
  await saveCredential(env, user.id, 'youtube', JSON.stringify(config));
  const redirectUri = new URL('/api/youtube/callback', request.url).toString();
  const state = await youtubeOAuthState(user.id, required(env.CREDENTIAL_ENCRYPTION_KEY, 'CREDENTIAL_ENCRYPTION_KEY'));
  const authorization = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorization.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code',
    scope: 'https://www.googleapis.com/auth/youtube.upload', access_type: 'offline',
    prompt: 'consent', include_granted_scopes: 'true', state,
  }).toString();
  return json({ authorization_url: authorization.toString() });
}
async function finishYoutubeOAuth(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const googleError = url.searchParams.get('error');
  if (googleError) return Response.redirect(new URL('/?youtube_error=' + encodeURIComponent(googleError), request.url).toString(), 302);
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  if (!code || !state) return json({ error: 'Google did not return an authorization code and state.' }, 400);
  const userId = await verifyYoutubeOAuthState(state, required(env.CREDENTIAL_ENCRYPTION_KEY, 'CREDENTIAL_ENCRYPTION_KEY'));
  const config = parseCredentialJson(await readCredential(env, userId, 'youtube'), 'YouTube');
  const redirectUri = new URL('/api/youtube/callback', request.url).toString();
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: config.client_id, client_secret: config.client_secret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  const result: any = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error_description || result.error || 'Google token exchange failed.');
  const refreshToken = result.refresh_token || config.refresh_token;
  if (!refreshToken) throw new Error('Google did not return a refresh token. Start Connect YouTube again and approve access.');
  await saveCredential(env, userId, 'youtube', JSON.stringify({ ...config, refresh_token: refreshToken }));
  return Response.redirect(new URL('/?youtube_connected=1', request.url).toString(), 302);
}

async function multipartAsset(request: Request, env: Env, user: User, url: URL): Promise<Response> {
  const kind = url.searchParams.get('kind') || '';
  const action = url.searchParams.get('action') || '';
  const supportedKinds = ['footage_assets', 'music_assets', 'sfx_assets', 'meme_assets'];
  if (!supportedKinds.includes(kind)) return json({ error: 'Choose a supported asset library.' }, 400);
  const prefix = 'assets/' + user.id + '/' + kind + '/';

  if (action === 'initiate') {
    const input: any = await request.json();
    const originalName = String(input.name || 'upload').slice(0, 180);
    const contentType = String(input.content_type || '').split(';')[0].trim().toLowerCase();
    const size = Number(input.size);
    const allowed = kind === 'footage_assets'
      ? ['video/mp4', 'video/webm', 'video/quicktime']
      : kind === 'meme_assets'
        ? ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
        : ['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/aac', 'audio/ogg', 'audio/flac'];
    if (!allowed.includes(contentType)) return json({ error: 'Unsupported file type: ' + contentType }, 415);
    if (!Number.isSafeInteger(size) || size <= 0 || size > 2 * 1024 * 1024 * 1024) return json({ error: 'Each file must be larger than 0 bytes and no larger than 2 GB.' }, 413);
    const safeName = originalName.normalize('NFKC').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '').slice(-100) || 'upload';
    const key = prefix + crypto.randomUUID() + '-' + safeName;
    const response = await b2MultipartRequest(env, key, 'POST', { uploads: '' }, undefined, contentType);
    const xml = await response.text();
    if (!response.ok) throw new Error('Could not start Backblaze multipart upload (' + response.status + '): ' + xml.slice(0, 300));
    const uploadId = xmlValue(xml, 'UploadId');
    if (!uploadId) throw new Error('Backblaze did not return a multipart upload ID.');
    return json({ ok: true, key, upload_id: uploadId, size, content_type: contentType, original_name: originalName });
  }

  const key = url.searchParams.get('key') || '';
  const uploadId = url.searchParams.get('upload_id') || '';
  if (!key.startsWith(prefix) || key.length > 240 || !uploadId || uploadId.length > 2048) return json({ error: 'Invalid multipart upload reference.' }, 400);

  if (action === 'part') {
    const partNumber = Number(url.searchParams.get('part_number'));
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000 || !request.body) return json({ error: 'Invalid upload part.' }, 400);
    const declaredLength = Number(request.headers.get('Content-Length') || 0);
    if (declaredLength > 10 * 1024 * 1024) return json({ error: 'Upload parts must be 10 MB or smaller.' }, 413);
    const bytes = await request.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > 10 * 1024 * 1024) return json({ error: 'Upload parts must be between 1 byte and 10 MB.' }, 413);
    const response = await b2MultipartRequest(env, key, 'PUT', { partNumber: String(partNumber), uploadId }, bytes, 'application/octet-stream');
    const detail = response.ok ? '' : (await response.text()).slice(0, 300);
    if (!response.ok) throw new Error('Backblaze part ' + partNumber + ' failed (' + response.status + '): ' + detail);
    const etag = response.headers.get('ETag');
    if (!etag) throw new Error('Backblaze did not return an ETag for part ' + partNumber + '.');
    return json({ ok: true, part_number: partNumber, etag });
  }

  if (action === 'complete') {
    const input: any = await request.json();
    const parts = Array.isArray(input.parts) ? input.parts : [];
    if (!parts.length || parts.length > 10000) return json({ error: 'Invalid multipart part list.' }, 400);
    const normalized = parts.map((part: any, index: number) => ({
      part_number: Number(part.part_number),
      etag: String(part.etag || ''),
    })).sort((a: any, b: any) => a.part_number - b.part_number);
    if (normalized.some((part: any, index: number) => !Number.isInteger(part.part_number) || part.part_number !== index + 1 || !part.etag || part.etag.length > 256)) {
      return json({ error: 'Upload parts are incomplete or invalid.' }, 400);
    }
    const xml = '<?xml version="1.0" encoding="UTF-8"?>' +
      '<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
      normalized.map((part: any) => '<Part><PartNumber>' + part.part_number + '</PartNumber><ETag>' + xmlEscape(part.etag) + '</ETag></Part>').join('') +
      '</CompleteMultipartUpload>';
    const response = await b2MultipartRequest(env, key, 'POST', { uploadId }, xml, 'application/xml');
    const resultXml = await response.text();
    if (!response.ok || /<Error[ >]/i.test(resultXml)) throw new Error('Backblaze could not complete the upload (' + response.status + '): ' + resultXml.slice(0, 300));
    const metadata = await db(env, kind, {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        user_id: user.id,
        storage_key: key,
        original_name: String(input.original_name || 'upload').slice(0, 180),
        enabled: true,
        ...(kind === 'sfx_assets' || kind === 'meme_assets' ? { content_type: String(input.content_type || 'application/octet-stream') } : {}),
      }),
    });
    if (!metadata?.[0]) {
      await b2Delete(env, key).catch(() => null);
      throw new Error('The file uploaded, but its library record could not be saved.');
    }
    return json({ ok: true, asset: metadata[0] }, 201);
  }

  if (action === 'abort') {
    const response = await b2MultipartRequest(env, key, 'DELETE', { uploadId });
    if (!response.ok && response.status !== 404) throw new Error('Could not cancel the Backblaze upload (' + response.status + ').');
    return json({ ok: true });
  }

  return json({ error: 'Unsupported multipart upload action.' }, 400);
}

async function getAssetFile(env: Env, user: User, kind: string, id: string): Promise<Response> {
  if (!['sfx_assets', 'meme_assets'].includes(kind) || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Invalid asset request.' }, 400);
  const rows = await db(env, kind + '?select=id,storage_key,content_type&user_id=eq.' +
    encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(id));
  const asset = rows?.[0];
  if (!asset || !asset.storage_key?.startsWith('assets/' + user.id + '/' + kind + '/')) return json({ error: 'Asset not found.' }, 404);
  const response = await b2Fetch(env, asset.storage_key, 'GET');
  if (!response.ok) return json({ error: 'Asset file could not be loaded.' }, response.status === 404 ? 404 : 502);
  return new Response(response.body, { headers: {
    'Content-Type': asset.content_type || 'application/octet-stream',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  }});
}

async function manageAsset(env: Env, user: User, input: any): Promise<Response> {
  const kind = input.kind;
  const id = String(input.id || '');
  if (!['footage_assets', 'music_assets', 'sfx_assets', 'meme_assets'].includes(kind) || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Invalid asset request.' }, 400);
  const rows = await db(env, kind + '?select=id,storage_key,enabled&user_id=eq.' + encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(id));
  const asset = rows?.[0];
  if (!asset) return json({ error: 'Asset not found.' }, 404);
  if (input.action === 'toggle') {
    const updated = await db(env, kind + '?user_id=eq.' + encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(id), {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ enabled: input.enabled === true }),
    });
    return json({ ok: true, asset: updated?.[0] || null });
  }
  if (input.action === 'delete') {
    if (!asset.storage_key?.startsWith('assets/' + user.id + '/' + kind + '/')) return json({ error: 'Asset path validation failed.' }, 403);
    await b2Delete(env, asset.storage_key);
    await db(env, kind + '?user_id=eq.' + encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
    return json({ ok: true });
  }
  return json({ error: 'Unknown asset action.' }, 400);
}

function parseCredentialJson(raw: string, provider: string): any {
  try { return JSON.parse(raw); }
  catch { throw new Error('The ' + provider + ' connection must be saved as valid JSON in Settings.'); }
}

async function b2PresignedGet(env: Env, key: string): Promise<string> {
  const url = await b2ObjectUrl(env, key);
  url.searchParams.set('X-Amz-Expires', '3600');
  const signed = await b2Signer(env).sign(new Request(url, { method: 'GET' }), { aws: { signQuery: true } });
  return signed.url;
}

async function youtubeAccessToken(config: any): Promise<string> {
  for (const field of ['client_id', 'client_secret', 'refresh_token']) {
    if (typeof config[field] !== 'string' || !config[field]) throw new Error('YouTube connection JSON is missing ' + field + '.');
  }
  const body = new URLSearchParams({
    client_id: config.client_id, client_secret: config.client_secret,
    refresh_token: config.refresh_token, grant_type: 'refresh_token',
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  });
  const result: any = await response.json();
  if (!response.ok || !result.access_token) throw new Error(result.error_description || result.error || 'Could not refresh the YouTube access token.');
  return result.access_token;
}

async function publishYoutube(env: Env, userId: string, video: any, script: any): Promise<any> {
  const config = parseCredentialJson(await readCredential(env, userId, 'youtube'), 'YouTube');
  const token = await youtubeAccessToken(config);
  const object = await b2Fetch(env, video.storage_key, 'GET');
  if (!object.ok || !object.body) throw new Error('The rendered MP4 is missing from Backblaze B2.');
  const title = String(script.title || 'Internet-culture rant').slice(0, 100);
  const metadata = {
    snippet: {
      title,
      description: String(script.caption_text || script.title || 'RantLoop').trim().slice(0, 5000),
      categoryId: '20',
      tags: ['Internet Culture', 'Memes', 'Commentary', 'Shorts'],
    },
    status: {
      privacyStatus: 'public',
      selfDeclaredMadeForKids: config.made_for_kids === true,
    },
  };
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(object.headers.get('Content-Length') || '0'),
      'X-Upload-Content-Type': 'video/mp4',
    },
    body: JSON.stringify(metadata),
  });
  if (!init.ok) throw new Error('YouTube upload initialization failed (' + init.status + '): ' + (await init.text()).slice(0, 300));
  const uploadUrl = init.headers.get('Location');
  if (!uploadUrl) throw new Error('YouTube did not return a resumable upload URL.');
  const upload = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'video/mp4', 'Content-Length': String(object.headers.get('Content-Length') || '0') },
    body: object.body,
  });
  const result: any = await upload.json().catch(() => ({}));
  if (!upload.ok || !result.id) throw new Error('YouTube video upload failed (' + upload.status + '): ' + JSON.stringify(result).slice(0, 300));
  return { external_id: result.id, external_url: 'https://www.youtube.com/shorts/' + result.id };
}

async function createInstagramContainer(env: Env, userId: string, video: any, script: any): Promise<any> {
  const config = parseCredentialJson(await readCredential(env, userId, 'instagram'), 'Instagram');
  const accessToken = config.system_user_access_token || config.page_access_token;
  if (!config.ig_user_id || !accessToken) throw new Error('Instagram connection needs ig_user_id and system_user_access_token.');
  const version = env.META_GRAPH_VERSION || 'v26.0';
  const videoUrl = await b2PresignedGet(env, video.storage_key);
  const form = new URLSearchParams({
    media_type: 'REELS', video_url: videoUrl,
    caption: String(script.caption_text || script.title || 'RantLoop').trim().slice(0, 2200),
    share_to_feed: 'true',
    access_token: accessToken,
  });
  const response = await fetch('https://graph.facebook.com/' + version + '/' + encodeURIComponent(config.ig_user_id) + '/media', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
  });
  const result: any = await response.json();
  if (!response.ok || !result.id) throw new Error(result?.error?.message || 'Instagram container creation failed.');
  return { container_id: result.id };
}

async function testInstagramConnection(env: Env, userId: string): Promise<any> {
  const config = parseCredentialJson(await readCredential(env, userId, 'instagram'), 'Instagram');
  const accessToken = config.system_user_access_token || config.page_access_token;
  if (!/^\d+$/.test(String(config.ig_user_id || '')) || !accessToken) throw new Error('Instagram connection needs a numeric ig_user_id and access token.');
  const version = env.META_GRAPH_VERSION || 'v26.0';
  const base = 'https://graph.facebook.com/' + version + '/';
  async function graph(path: string, method: 'GET' | 'POST' = 'GET', params?: URLSearchParams): Promise<any> {
    const url = base + path + (method === 'GET' ? (path.includes('?') ? '&' : '?') + 'access_token=' + encodeURIComponent(accessToken) : '');
    const response = await fetch(url, method === 'POST' ? {
      method, headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...(params ? Object.fromEntries(params.entries()) : {}), access_token: accessToken }),
    } : undefined);
    const body: any = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || ('Instagram API returned ' + response.status));
    return body;
  }
  const checks: any[] = [];
  let media: any = null;
  let profileOk = false;
  try {
    const profile = await graph(encodeURIComponent(config.ig_user_id) + '?fields=id,username');
    profileOk = true;
    checks.push({ name: 'Account access', status: 'passed', detail: '@' + (profile.username || 'connected') + ' · account profile is readable' });
  } catch (error) { checks.push({ name: 'Account access', status: 'failed', detail: error instanceof Error ? error.message : 'Could not read Instagram profile.' }); }
  try {
    media = await graph(encodeURIComponent(config.ig_user_id) + '/media?fields=id,media_type&limit=1');
    checks.push({ name: 'Media access', status: 'passed', detail: 'Can read your Instagram media.' });
  } catch (error) { checks.push({ name: 'Media access', status: 'failed', detail: error instanceof Error ? error.message : 'Could not read media.' }); }
  if (media?.data?.[0]?.id) {
    try {
      await graph(encodeURIComponent(media.data[0].id) + '/comments?fields=id&limit=1');
      checks.push({ name: 'Comment access', status: 'passed', detail: 'Can read comments on a recent media item.' });
    } catch (error) { checks.push({ name: 'Comment access', status: 'failed', detail: error instanceof Error ? error.message : 'Could not read comments.' }); }
  } else {
    checks.push({ name: 'Comment access', status: 'not_tested', detail: 'No recent media item was available to check.' });
  }

  // Verify the token's granted scopes without sending a message.
  try {
    const permissions = await graph('me/permissions');
    const granted = new Set((permissions?.data || []).filter((item: any) => item.status === 'granted').map((item: any) => item.permission));
    const hasMessaging = granted.has('instagram_manage_messages');
    checks.push({
      name: 'DM permission',
      status: hasMessaging ? 'passed' : 'failed',
      detail: hasMessaging ? 'instagram_manage_messages is granted. No DM was sent; actual delivery is not tested.' : 'instagram_manage_messages is not shown as granted for this token.',
    });
  } catch (error) {
    checks.push({ name: 'DM permission', status: 'not_tested', detail: 'Could not inspect granted token permissions: ' + (error instanceof Error ? error.message : 'permission lookup failed') + '. No DM was sent.' });
  }
  try {
    await graph(encodeURIComponent(config.ig_user_id) + '/conversations?platform=instagram&limit=1');
    checks.push({ name: 'Messaging inbox access', status: 'passed', detail: 'The messaging inbox read endpoint is accessible. This does not test sending.' });
  } catch (error) { checks.push({ name: 'Messaging inbox access', status: 'failed', detail: error instanceof Error ? error.message : 'Could not read messaging inbox.' }); }

  // A Reel container is a non-published draft resource. Deliberately stop before /media_publish.
  if (profileOk) {
    try {
      const videos = await db(env, 'videos?select=id,storage_key,status&user_id=eq.' + encodeURIComponent(userId) + '&status=eq.rendered&order=created_at.desc&limit=1');
      const video = videos?.[0];
      if (!video?.storage_key) {
        checks.push({ name: 'Reel publishing', status: 'not_tested', detail: 'No rendered video is available to create a test Reel container. Nothing was posted.' });
      } else {
        const videoUrl = await b2PresignedGet(env, video.storage_key);
        const container = await graph(encodeURIComponent(config.ig_user_id) + '/media', 'POST', new URLSearchParams({
          media_type: 'REELS', video_url: videoUrl,
          caption: 'RantLoop API connection test — not published',
          share_to_feed: 'false',
        }));
        if (!container?.id) throw new Error('Instagram did not return a Reel container ID.');
        let containerStatus = 'accepted';
        try {
          const status = await graph(encodeURIComponent(container.id) + '?fields=status_code,status');
          containerStatus = status.status_code || status.status || 'accepted';
        } catch { /* Container creation itself is the publish-permission probe. */ }
        checks.push({
          name: 'Reel container creation',
          status: 'passed',
          detail: 'Instagram accepted a test Reel container (' + containerStatus + '). It was NOT published; no /media_publish call was made. The temporary container will expire automatically.',
        });
      }
    } catch (error) {
      checks.push({ name: 'Reel container creation', status: 'failed', detail: error instanceof Error ? error.message : 'Could not create a test Reel container. Nothing was published.' });
    }
  } else {
    checks.push({ name: 'Reel container creation', status: 'not_tested', detail: 'Account access failed, so a test container was not created. Nothing was posted.' });
  }
  return { checks, safe: true };
}
async function processInstagramContainers(env: Env): Promise<void> {
  // Repair links for already-published Reels: Meta media IDs are not Reel shortcodes.
  const publishedJobs = await db(env, 'publishing_jobs?select=id,user_id,external_id,external_url&platform=eq.instagram&status=eq.succeeded&limit=5');
  for (const job of publishedJobs || []) {
    try {
      if (!job.external_id) continue;
      const config = parseCredentialJson(await readCredential(env, job.user_id, 'instagram'), 'Instagram');
      const accessToken = config.system_user_access_token || config.page_access_token;
      if (!accessToken) continue;
      const version = env.META_GRAPH_VERSION || 'v26.0';
      const permalinkResponse = await fetch('https://graph.facebook.com/' + version + '/' + encodeURIComponent(job.external_id) +
        '?fields=permalink&access_token=' + encodeURIComponent(accessToken));
      const permalinkData: any = await permalinkResponse.json();
      if (permalinkResponse.ok && typeof permalinkData.permalink === 'string' && permalinkData.permalink &&
          permalinkData.permalink !== job.external_url) {
        await db(env, 'publishing_jobs?id=eq.' + encodeURIComponent(job.id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ external_url: permalinkData.permalink }),
        });
      }
    } catch { /* Link repair is best-effort and must not interrupt pending uploads. */ }
  }

  const jobs = await db(env, 'publishing_jobs?select=id,user_id,video_id,external_id&platform=eq.instagram&status=eq.running&limit=5');
  for (const job of jobs || []) {
    try {
      const config = parseCredentialJson(await readCredential(env, job.user_id, 'instagram'), 'Instagram');
      const accessToken = config.system_user_access_token || config.page_access_token;
      if (!accessToken) throw new Error('Instagram connection is missing system_user_access_token.');
      const version = env.META_GRAPH_VERSION || 'v26.0';
      const statusResponse = await fetch('https://graph.facebook.com/' + version + '/' + encodeURIComponent(job.external_id) +
        '?fields=status_code,status&access_token=' + encodeURIComponent(accessToken));
      const status: any = await statusResponse.json();
      if (!statusResponse.ok) throw new Error(status?.error?.message || 'Instagram container status check failed.');
      if (status.status_code === 'ERROR' || status.status_code === 'EXPIRED') {
        throw new Error(status.status || 'Instagram rejected or expired the Reel container.');
      }
      if (status.status_code !== 'FINISHED') continue;
      const publishResponse = await fetch('https://graph.facebook.com/' + version + '/' + encodeURIComponent(config.ig_user_id) + '/media_publish', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ creation_id: job.external_id, access_token: accessToken }),
      });
      const published: any = await publishResponse.json();
      if (!publishResponse.ok || !published.id) throw new Error(published?.error?.message || 'Instagram Reel publish failed.');
      let permalink: string | null = null;
      try {
        const permalinkResponse = await fetch('https://graph.facebook.com/' + version + '/' + encodeURIComponent(published.id) +
          '?fields=permalink&access_token=' + encodeURIComponent(accessToken));
        const permalinkData: any = await permalinkResponse.json();
        if (permalinkResponse.ok && typeof permalinkData.permalink === 'string') permalink = permalinkData.permalink;
      } catch { /* Publishing succeeded; link can be repaired by the next scheduled run. */ }
      await db(env, 'publishing_jobs?id=eq.' + encodeURIComponent(job.id), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ status: 'succeeded', external_id: published.id, external_url: permalink, error: null }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Instagram publishing failed.';
      await db(env, 'publishing_jobs?id=eq.' + encodeURIComponent(job.id), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ status: 'failed', error: message.slice(0, 500) }),
      }).catch(() => null);
    }
  }
}

async function publishVideo(env: Env, user: User, videoId: string, selectedPlatform: 'youtube' | 'instagram'): Promise<any> {
  const videos = await db(env, 'videos?select=id,user_id,script_id,storage_key,status&user_id=eq.' +
    encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(videoId));
  const video = videos?.[0];
  if (!video || video.status !== 'rendered' || !video.storage_key) throw new Error('Only successfully rendered videos can be published.');
  const scripts = await db(env, 'scripts?select=id,title,narration,caption_text&user_id=eq.' + encodeURIComponent(user.id) +
    '&id=eq.' + encodeURIComponent(video.script_id));
  const script = scripts?.[0];
  if (!script) throw new Error('The source script for this video could not be found.');
  const outcomes: any = {};
  for (const platform of [selectedPlatform]) {
    const existing = await db(env, 'publishing_jobs?select=id,status,external_id&user_id=eq.' +
      encodeURIComponent(user.id) + '&video_id=eq.' + encodeURIComponent(video.id) + '&platform=eq.' + platform);
    let job = existing?.[0];
    if (job?.status === 'succeeded') { outcomes[platform] = { status: 'succeeded', external_id: job.external_id }; continue; }
    if (job?.status === 'running' && job.external_id) { outcomes[platform] = { status: 'processing', external_id: job.external_id }; continue; }
    if (!job) {
      const created = await db(env, 'publishing_jobs?on_conflict=video_id,platform', {
        method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify({ user_id: user.id, video_id: video.id, platform, idempotency_key: video.id + ':' + platform, status: 'running', attempts: 1 }),
      });
      job = created?.[0];
      if (!job) {
        const reread = await db(env, 'publishing_jobs?select=id,status,external_id&user_id=eq.' +
          encodeURIComponent(user.id) + '&video_id=eq.' + encodeURIComponent(video.id) + '&platform=eq.' + platform);
        job = reread?.[0];
      }
    } else {
      await db(env, 'publishing_jobs?id=eq.' + encodeURIComponent(job.id), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'running', attempts: 1, error: null }),
      });
    }
    if (!job) { outcomes[platform] = { status: 'failed', error: 'Could not create publishing job.' }; continue; }
    try {
      if (platform === 'youtube') {
        const result = await publishYoutube(env, user.id, video, script);
        await db(env, 'publishing_jobs?id=eq.' + encodeURIComponent(job.id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'succeeded', external_id: result.external_id, external_url: result.external_url, error: null }),
        });
        outcomes.youtube = { status: 'succeeded', ...result };
      } else {
        const result = await createInstagramContainer(env, user.id, video, script);
        await db(env, 'publishing_jobs?id=eq.' + encodeURIComponent(job.id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'running', external_id: result.container_id, error: null }),
        });
        outcomes.instagram = { status: 'processing', container_id: result.container_id };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Publishing failed.';
      await db(env, 'publishing_jobs?id=eq.' + encodeURIComponent(job.id), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'failed', error: message.slice(0, 500) }),
      }).catch(() => null);
      outcomes[platform] = { status: 'failed', error: message };
    }
  }
  return outcomes;
}

async function rerenderExistingVideo(env: Env, user: User, videoId: string): Promise<any> {
  const videos = await db(env, 'videos?select=id,user_id,status,voiceover_id&user_id=eq.' +
    encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(videoId));
  const video = videos?.[0];
  if (!video) throw new Error('Video not found in your workspace.');
  if (!video.voiceover_id) throw new Error('This video has no saved voiceover to reuse.');
  const activeJobs = await db(env, 'render_jobs?select=id,status,updated_at,created_at&video_id=eq.' +
    encodeURIComponent(video.id) + '&status=in.(queued,dispatched,running)&order=created_at.desc&limit=1');
  if (activeJobs?.[0]) {
    const activeJob = activeJobs[0];
    const staleBefore = Date.now() - 30 * 60 * 1000;
    if (Date.parse(activeJob.updated_at || activeJob.created_at) > staleBefore) {
      return { video_id: video.id, render_job_id: activeJob.id, status: activeJob.status, already_queued: true };
    }
    await db(env, 'render_jobs?id=eq.' + encodeURIComponent(activeJob.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: 'Render job timed out before completion.' }),
    });
    if (['queued', 'rendering'].includes(String(video.status))) {
      await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ status: 'failed', error: 'The previous render timed out. Retrying now.' }),
      });
      video.status = 'failed';
    }
  }
  if (!['rendered', 'failed', 'expired'].includes(String(video.status))) {
    throw new Error('This video cannot be re-rendered while its status is ' + video.status + '.');
  }
  const voiceovers = await db(env, 'voiceovers?select=id,storage_key,status&user_id=eq.' +
    encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(video.voiceover_id));
  if (voiceovers?.[0]?.status !== 'succeeded' || !voiceovers?.[0]?.storage_key ||
      !String(voiceovers[0].storage_key).startsWith('voiceovers/' + user.id + '/')) {
    throw new Error('The saved voiceover has failed, expired, or is missing. Generate a new voiceover first.');
  }

  // Atomically claim the video before creating a job. A second click cannot
  // create another render while the first request has it queued.
  const claimed = await db(env, 'videos?id=eq.' + encodeURIComponent(video.id) +
    '&user_id=eq.' + encodeURIComponent(user.id) + '&status=in.(rendered,failed,expired)', {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'queued', storage_key: null, error: null }),
    });
  if (!claimed?.[0]) {
    const activeJobs = await db(env, 'render_jobs?select=id,status&video_id=eq.' +
      encodeURIComponent(video.id) + '&status=in.(queued,dispatched,running)&limit=1');
    if (activeJobs?.[0]) return { video_id: video.id, render_job_id: activeJobs[0].id, status: activeJobs[0].status, already_queued: true };
    throw new Error('A render for this video has already been started. Refresh the library for its latest status.');
  }

  let jobId: string | null = null;
  try {
    const idempotencyKey = await sha256(video.id + ':rerender:' + crypto.randomUUID());
    const jobs = await db(env, 'render_jobs', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ user_id: user.id, video_id: video.id, idempotency_key: idempotencyKey, status: 'queued' }),
    });
    const job = jobs?.[0];
    if (!job?.id) throw new Error('Could not create a render job.');
    jobId = job.id;

    const owner = required(env.GITHUB_OWNER, 'GITHUB_OWNER');
    const repository = required(env.GITHUB_REPO, 'GITHUB_REPO');
    const workflow = env.GITHUB_WORKFLOW || 'render-video.yml';
    const branch = env.GITHUB_BRANCH || 'main';
    const dispatch = await fetch('https://api.github.com/repos/' + owner + '/' + repository + '/actions/workflows/' + workflow + '/dispatches', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + required(env.GITHUB_TOKEN, 'GITHUB_TOKEN'),
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        'User-Agent': 'RantLoop',
      },
      body: JSON.stringify({ ref: branch, inputs: { job_id: job.id, video_id: video.id, user_id: user.id } }),
    });
    if (!dispatch.ok) throw new Error('GitHub Actions dispatch failed (' + dispatch.status + '): ' + (await dispatch.text()).slice(0, 300));
    await db(env, 'render_jobs?id=eq.' + encodeURIComponent(job.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'dispatched', attempts: 1, error: null }),
    });
    await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'rendering', error: null }),
    });
    return { video_id: video.id, render_job_id: job.id, status: 'dispatched' };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Re-render dispatch failed.';
    if (jobId) await db(env, 'render_jobs?id=eq.' + encodeURIComponent(jobId), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: message.slice(0, 500) }),
    }).catch(() => null);
    await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: message.slice(0, 500) }),
    }).catch(() => null);
    throw error;
  }
}

async function getVideoFile(env: Env, user: User, videoId: string): Promise<Response> {
  const rows = await db(env, 'videos?select=id,storage_key,script_id&user_id=eq.' + encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(videoId));
  const video = rows?.[0];
  if (!video?.storage_key || !video.storage_key.startsWith('videos/' + user.id + '/')) return json({ error: 'Rendered video not found.' }, 404);
  const object = await b2Fetch(env, video.storage_key, 'GET');
  if (!object.ok || !object.body) return json({ error: 'Rendered video file is missing from Backblaze B2.' }, 404);
  const headers = new Headers({
    'Content-Type': object.headers.get('Content-Type') || 'video/mp4',
    'Content-Disposition': 'attachment; filename="rantloop-' + video.id + '.mp4"',
    'Cache-Control': 'private, no-store',
  });
  const size = object.headers.get('Content-Length');
  if (size) headers.set('Content-Length', size);
  return new Response(object.body, { headers });
}

async function getVoiceoverFile(env: Env, user: User, voiceoverId: string): Promise<Response> {
  const rows = await db(env, 'voiceovers?select=id,storage_key&user_id=eq.' + encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(voiceoverId));
  const voiceover = rows?.[0];
  if (!voiceover?.storage_key || !voiceover.storage_key.startsWith('voiceovers/' + user.id + '/') || !voiceover.storage_key.endsWith('.mp3')) {
    return json({ error: 'Voiceover audio not found.' }, 404);
  }
  const object = await b2Fetch(env, voiceover.storage_key, 'GET');
  if (!object.ok || !object.body) return json({ error: 'Voiceover file is missing from Backblaze B2.' }, 404);
  const headers = new Headers({
    'Content-Type': 'audio/mpeg',
    'Content-Disposition': 'inline; filename="rantloop-voiceover-' + voiceover.id + '.mp3"',
    'Cache-Control': 'private, no-store',
    'Accept-Ranges': 'none',
  });
  const size = object.headers.get('Content-Length');
  if (size) headers.set('Content-Length', size);
  return new Response(object.body, { headers });
}


async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function cleanupExpiredMedia(env: Env): Promise<void> {
  const cutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const videos = await db(env, 'videos?select=id,user_id,storage_key&status=eq.rendered&storage_key=not.is.null&created_at=lt.' +
    encodeURIComponent(cutoff) + '&limit=50');
  for (const video of videos || []) {
    const key = String(video.storage_key || '');
    if (!key.startsWith('videos/' + video.user_id + '/') || !key.endsWith('.mp4')) continue;
    await b2Delete(env, key);
    await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'expired', storage_key: null, error: 'The stored MP4 expired after 14 days.' }),
    });
  }
  const voiceovers = await db(env, 'voiceovers?select=id,user_id,storage_key&storage_key=not.is.null&created_at=lt.' +
    encodeURIComponent(cutoff) + '&limit=50');
  for (const voiceover of voiceovers || []) {
    const key = String(voiceover.storage_key || '');
    if (!key.startsWith('voiceovers/' + voiceover.user_id + '/') || !key.endsWith('.mp3')) continue;
    await b2Delete(env, key);
    await b2Delete(env, key.replace(/\.mp3$/, '.captions.json'));
    await db(env, 'voiceovers?id=eq.' + encodeURIComponent(voiceover.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ storage_key: null }),
    });
  }
}

async function recoverStaleRenderJobs(env: Env): Promise<void> {
  // GitHub Actions renders have a 25-minute hard timeout. Allow a buffer for
  // queue delays, then fail abandoned records so they can be retried.
  const cutoff = new Date(Date.now() - 35 * 60 * 1000).toISOString();
  const staleJobs = await db(env, 'render_jobs?select=id,video_id&status=in.(queued,dispatched,running)&updated_at=lt.' +
    encodeURIComponent(cutoff) + '&limit=100');
  for (const job of staleJobs || []) {
    await db(env, 'render_jobs?id=eq.' + encodeURIComponent(job.id) + '&status=in.(queued,dispatched,running)', {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: 'Render timed out or remained queued for more than 35 minutes.' }),
    });
    const videos = await db(env, 'videos?select=id,status&id=eq.' + encodeURIComponent(job.video_id));
    if (videos?.[0] && ['queued', 'rendering'].includes(String(videos[0].status))) {
      await db(env, 'videos?id=eq.' + encodeURIComponent(job.video_id), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ status: 'failed', error: 'Render timed out. Use Re-render to retry this video.' }),
      });
    }
  }

  // Clear orphaned TTS records too. A stalled Fish Audio stream may leave the
  // voiceover running even when its video reservation has already timed out.
  const staleVoiceovers = await db(env, 'voiceovers?select=id&status=eq.running&updated_at=lt.' + encodeURIComponent(cutoff) + '&limit=100');
  for (const voiceover of staleVoiceovers || []) {
    await db(env, 'voiceovers?id=eq.' + encodeURIComponent(voiceover.id) + '&status=eq.running', {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: 'Fish Audio stream timed out or stalled. Retry voiceover generation.' }),
    });
  }

  // Also clear abandoned reservations that crashed before a render job existed.
  const staleVideos = await db(env, 'videos?select=id,voiceover_id&status=in.(queued,rendering)&updated_at=lt.' +
    encodeURIComponent(cutoff) + '&limit=100');
  for (const video of staleVideos || []) {
    const activeJobs = await db(env, 'render_jobs?select=id&video_id=eq.' +
      encodeURIComponent(video.id) + '&status=in.(queued,dispatched,running)&limit=1');
    if (activeJobs?.length) continue;
    if (video.voiceover_id) {
      const voiceovers = await db(env, 'voiceovers?select=id,status,updated_at&id=eq.' +
        encodeURIComponent(video.voiceover_id));
      const voiceover = voiceovers?.[0];
      if (voiceover?.status === 'running' && Date.parse(voiceover.updated_at || '') < Date.parse(cutoff)) {
        await db(env, 'voiceovers?id=eq.' + encodeURIComponent(voiceover.id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'failed', error: 'Voiceover generation timed out.' }),
        });
      }
    }
    await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: 'The render queue reservation timed out. Retry from the script inbox.' }),
    });
  }
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function deleteVoiceoversForScript(env: Env, user: User, scriptId: string): Promise<number> {
  const rows = await db(env, 'voiceovers?select=id,storage_key,status&user_id=eq.' +
    encodeURIComponent(user.id) + '&script_id=eq.' + encodeURIComponent(scriptId));
  for (const voiceover of rows || []) {
    if (voiceover.status === 'running') throw new Error('A voiceover is still generating. Wait for it to finish before replacing it.');
    const linkedVideos = await db(env, 'videos?select=id&user_id=eq.' + encodeURIComponent(user.id) +
      '&voiceover_id=eq.' + encodeURIComponent(voiceover.id));
    for (const video of linkedVideos || []) {
      await db(env, 'videos?id=eq.' + encodeURIComponent(video.id) + '&user_id=eq.' + encodeURIComponent(user.id), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ voiceover_id: null, status: 'failed', storage_key: null, error: 'Voiceover was deleted. Generate a new voiceover before rendering.' }),
      });
    }
    const key = String(voiceover.storage_key || '');
    if (key.startsWith('voiceovers/' + user.id + '/') && key.endsWith('.mp3')) {
      await b2Delete(env, key);
      await b2Delete(env, key.replace(/\.mp3$/, '.captions.json'));
    }
    await db(env, 'voiceovers?id=eq.' + encodeURIComponent(voiceover.id) + '&user_id=eq.' + encodeURIComponent(user.id), {
      method: 'DELETE', headers: { Prefer: 'return=minimal' },
    });
  }
  return (rows || []).length;
}

async function createVoiceoverAndRender(env: Env, user: User, scriptId: string, voiceoverOnly = false): Promise<any> {
  const scripts = await db(env, 'scripts?select=id,user_id,title,narration&user_id=eq.' +
    encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(scriptId));
  const script = scripts?.[0];
  if (!script) throw new Error('Script not found in your workspace.');

  // Use the saved narration verbatim. RantLoop's current niche is
  // everyday situations and school life; do not append legacy gaming CTAs.
  const spokenNarration = String(script.narration || '').trim();
  if (!spokenNarration) throw new Error('This script has no narration.');

  // One production video per script. Return an existing in-progress or finished
  // video instead of generating another voiceover/video on repeat clicks.
  const existingRows = await db(env, 'videos?select=id,status,voiceover_id,updated_at&user_id=eq.' +
    encodeURIComponent(user.id) + '&script_id=eq.' + encodeURIComponent(scriptId) +
    '&order=created_at.desc&limit=1');
  let video = existingRows?.[0];
  if (video?.status === 'rendered' && !voiceoverOnly) {
    const existingVoiceover = video.voiceover_id
      ? (await db(env, 'voiceovers?select=id,character_count&id=eq.' + encodeURIComponent(video.voiceover_id)))?.[0]
      : null;
    if (existingVoiceover?.character_count === spokenNarration.length) {
      return { video_id: video.id, status: video.status, already_exists: true };
    }
    // The script narration has changed (for example, the fixed CTA was added).
    // Mark the old render stale so the next Generate action creates a fresh
    // voiceover and render instead of silently reusing audio without the CTA.
    await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', storage_key: null, error: 'Narration changed. Generate again to create an updated voiceover and render.' }),
    });
    video.status = 'failed';
  }
  if (video && ['queued', 'rendering'].includes(String(video.status))) {
    const [activeJobs, linkedVoiceovers] = await Promise.all([
      db(env, 'render_jobs?select=id,status,updated_at,created_at&video_id=eq.' +
        encodeURIComponent(video.id) + '&status=in.(queued,dispatched,running)&order=created_at.desc&limit=1'),
      video.voiceover_id
        ? db(env, 'voiceovers?select=id,status,storage_key,updated_at,created_at&id=eq.' + encodeURIComponent(video.voiceover_id))
        : Promise.resolve([]),
    ]);
    const activeJob = activeJobs?.[0];
    const linkedVoiceover = linkedVoiceovers?.[0];
    const staleBefore = Date.now() - 30 * 60 * 1000;
    const jobIsFresh = Boolean(activeJob && Date.parse(activeJob.updated_at || activeJob.created_at) > staleBefore);
    const voiceoverIsFresh = Boolean(linkedVoiceover?.status === 'running' &&
      Date.parse(linkedVoiceover.updated_at || linkedVoiceover.created_at) > staleBefore);
    const reservationIsFresh = !activeJob && Date.parse(video.updated_at || '') > staleBefore;
    if (jobIsFresh || voiceoverIsFresh || reservationIsFresh) {
      return { video_id: video.id, status: video.status, already_exists: true };
    }

    // Recover abandoned queue entries instead of leaving them stuck forever.
    if (activeJob) await db(env, 'render_jobs?id=eq.' + encodeURIComponent(activeJob.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: 'Render job timed out before completion.' }),
    });
    if (linkedVoiceover?.status === 'running') await db(env, 'voiceovers?id=eq.' + encodeURIComponent(linkedVoiceover.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: 'Voiceover generation timed out.' }),
    });
    await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: 'The previous queue attempt timed out. Retrying now.' }),
    });
    video.status = 'failed';
    if (linkedVoiceover?.status === 'succeeded' && linkedVoiceover.storage_key) {
      return await rerenderExistingVideo(env, user, video.id);
    }
  }

  // Reuse an earlier failed/expired video row. For a new script, reserve its
  // unique active row before calling Fish Audio so simultaneous requests race
  // on the database constraint rather than creating duplicate videos.
  if (video) {
    const claimed = await db(env, 'videos?id=eq.' + encodeURIComponent(video.id) +
      '&user_id=eq.' + encodeURIComponent(user.id) + '&status=in.(failed,expired,draft)', {
        method: 'PATCH', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'queued', storage_key: null, error: null }),
      });
    if (!claimed?.[0]) {
      const current = await db(env, 'videos?select=id,status&user_id=eq.' +
        encodeURIComponent(user.id) + '&script_id=eq.' + encodeURIComponent(scriptId) +
        '&order=created_at.desc&limit=1');
      if (current?.[0]) return { video_id: current[0].id, status: current[0].status, already_exists: true };
      throw new Error('Could not reserve this script for rendering. Refresh and try again.');
    }
    video = claimed[0];
  } else {
    try {
      const reserved = await db(env, 'videos', {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ user_id: user.id, script_id: scriptId, status: 'queued' }),
      });
      video = reserved?.[0];
    } catch (error) {
      const current = await db(env, 'videos?select=id,status&user_id=eq.' +
        encodeURIComponent(user.id) + '&script_id=eq.' + encodeURIComponent(scriptId) +
        '&order=created_at.desc&limit=1');
      if (current?.[0] && ['queued', 'rendering', 'rendered'].includes(String(current[0].status))) {
        return { video_id: current[0].id, status: current[0].status, already_exists: true };
      }
      throw error;
    }
  }
  if (!video?.id) throw new Error('Could not reserve a video record for this script.');

  let voiceover: any = null;
  let createdJobId: string | null = null;
  try {
    const fishKey = await readCredential(env, user.id, 'fish_audio');
    const voiceId = await readCredential(env, user.id, 'fish_audio_voice');
    const voiceovers = await db(env, 'voiceovers', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ user_id: user.id, script_id: scriptId, provider: 'fish_audio', provider_voice_id: voiceId, status: 'running', attempts: 1 }),
    });
    voiceover = voiceovers?.[0];
    if (!voiceover?.id) throw new Error('Could not create a voiceover record.');

    const response = await fetch('https://api.fish.audio/v1/tts/stream/with-timestamp', {
      method: 'POST',
      // Fail a stalled provider stream cleanly instead of leaving a queued video and
      // running voiceover reservation behind until the stale-job sweeper runs.
      signal: AbortSignal.timeout(120_000),
      headers: { Authorization: 'Bearer ' + fishKey, 'Content-Type': 'application/json', model: 's2.1-pro-free' },
      body: JSON.stringify({ text: spokenNarration, reference_id: voiceId, format: 'mp3', latency: 'balanced' }),
    });
    if (!response.ok || !response.body) {
      const errorText = await response.text();
      throw new Error('Fish Audio failed (' + response.status + '): ' + errorText.slice(0, 300));
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const audioParts: Uint8Array[] = [];
    const alignments = new Map<number, any>();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || '';
      for (const eventText of events) {
        const line = eventText.split(/\r?\n/).find((part) => part.startsWith('data:'));
        if (!line) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        const event = JSON.parse(payload);
        if (event.audio_base64) audioParts.push(decodeBase64(event.audio_base64));
        if (event.alignment) alignments.set(event.chunk_seq, {
          offset: event.chunk_audio_offset_sec || 0,
          segments: event.alignment.segments || [],
        });
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const line = buffer.split(/\r?\n/).find((part) => part.startsWith('data:'));
      if (line) {
        const payload = line.slice(5).trim();
        if (payload && payload !== '[DONE]') {
          const event = JSON.parse(payload);
          if (event.audio_base64) audioParts.push(decodeBase64(event.audio_base64));
          if (event.alignment) alignments.set(event.chunk_seq, { offset: event.chunk_audio_offset_sec || 0, segments: event.alignment.segments || [] });
        }
      }
    }
    const audioLength = audioParts.reduce((sum, part) => sum + part.length, 0);
    if (!audioLength) throw new Error('Fish Audio returned an empty voiceover.');
    const audio = new Uint8Array(audioLength);
    let cursor = 0;
    for (const part of audioParts) { audio.set(part, cursor); cursor += part.length; }
    const segments = [...alignments.entries()].sort((a, b) => a[0] - b[0])
      .flatMap(([, item]) => item.segments.map((segment: any) => ({
        text: segment.text, start: segment.start + item.offset, end: segment.end + item.offset,
      })));
    if (!segments.length) throw new Error('Fish Audio did not return caption timestamps. Try again.');
    const audioKey = 'voiceovers/' + user.id + '/' + voiceover.id + '.mp3';
    const captionsKey = 'voiceovers/' + user.id + '/' + voiceover.id + '.captions.json';
    await b2Put(env, audioKey, audio, 'audio/mpeg');
    await b2Put(env, captionsKey, JSON.stringify(segments), 'application/json');
    const durationMs = Math.round(Math.max(...segments.map((s: any) => s.end)) * 1000);
    await db(env, 'voiceovers?id=eq.' + encodeURIComponent(voiceover.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ storage_key: audioKey, duration_ms: durationMs, character_count: spokenNarration.length, status: 'succeeded', error: null }),
    });
    await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ voiceover_id: voiceover.id, status: voiceoverOnly ? 'draft' : 'queued', storage_key: null, error: null }),
    });
    if (voiceoverOnly) return { video_id: video.id, voiceover_id: voiceover.id, status: 'succeeded', rendered: false };

    const idempotencyKey = await sha256(video.id + ':render:' + voiceover.id);
    const jobs = await db(env, 'render_jobs', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ user_id: user.id, video_id: video.id, idempotency_key: idempotencyKey, status: 'queued' }),
    });
    const job = jobs?.[0];
    if (!job?.id) throw new Error('Could not create a render job.');
    createdJobId = job.id;

    const owner = required(env.GITHUB_OWNER, 'GITHUB_OWNER');
    const repository = required(env.GITHUB_REPO, 'GITHUB_REPO');
    const workflow = env.GITHUB_WORKFLOW || 'render-video.yml';
    const branch = env.GITHUB_BRANCH || 'main';
    const dispatch = await fetch('https://api.github.com/repos/' + owner + '/' + repository + '/actions/workflows/' + workflow + '/dispatches', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + required(env.GITHUB_TOKEN, 'GITHUB_TOKEN'),
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        'User-Agent': 'RantLoop',
      },
      body: JSON.stringify({ ref: branch, inputs: { job_id: job.id, video_id: video.id, user_id: user.id } }),
    });
    if (!dispatch.ok) throw new Error('GitHub Actions dispatch failed (' + dispatch.status + '): ' + (await dispatch.text()).slice(0, 300));
    await db(env, 'render_jobs?id=eq.' + encodeURIComponent(job.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'dispatched', attempts: 1, error: null }),
    });
    await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'rendering', error: null }),
    });
    return { video_id: video.id, render_job_id: job.id, status: 'dispatched' };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Voiceover generation failed.';
    if (voiceover?.id) await db(env, 'voiceovers?id=eq.' + encodeURIComponent(voiceover.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: message.slice(0, 500) }),
    }).catch(() => null);
    if (createdJobId) await db(env, 'render_jobs?id=eq.' + encodeURIComponent(createdJobId), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: message.slice(0, 500) }),
    }).catch(() => null);
    await db(env, 'videos?id=eq.' + encodeURIComponent(video.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error: message.slice(0, 500) }),
    }).catch(() => null);
    throw error;
  }
}

function currentIstSlotStart(now = new Date()): string | null {
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const hour = ist.getUTCHours();
  if (hour < 10) return null;
  const slotHour = hour >= 18 ? 18 : 10;
  const startUtc = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), slotHour, 0, 0) - 330 * 60 * 1000;
  return new Date(startUtc).toISOString();
}

async function autoRenderScheduled(env: Env): Promise<void> {
  const slotStart = currentIstSlotStart();
  console.log('RantLoop auto-render cron entered', new Date().toISOString(), 'slotStart', slotStart);
  if (!slotStart) return;
  const settings = await db(env, 'automation_settings?select=user_id,enabled,auto_publish&enabled=eq.true&auto_publish=eq.true&limit=100');
  console.log('RantLoop auto-render eligible settings', (settings || []).length);
  for (const setting of settings || []) {
    const user: User = { id: String(setting.user_id) };
    try {
      const slotVideos = await db(env, 'videos?select=id,status,created_at&user_id=eq.' +
        encodeURIComponent(user.id) + '&created_at=gte.' + encodeURIComponent(slotStart) + '&limit=1');
      console.log('RantLoop auto-render slot videos', user.id, (slotVideos || []).length);
      if (slotVideos?.length) continue;
      const scripts = await db(env, 'scripts?select=id,title,status,created_at&user_id=eq.' +
        encodeURIComponent(user.id) + '&status=eq.draft&order=created_at.desc&limit=10');
      console.log('RantLoop auto-render draft scripts', user.id, (scripts || []).length);
      for (const script of scripts || []) {
        const prior = await db(env, 'videos?select=id,status&user_id=eq.' +
          encodeURIComponent(user.id) + '&script_id=eq.' + encodeURIComponent(script.id) +
          '&order=created_at.desc&limit=1');
        const status = String(prior?.[0]?.status || '');
        console.log('RantLoop auto-render candidate', script.id, 'prior status', status || 'none');
        if (['queued', 'rendering', 'rendered'].includes(status)) continue;
        const result = await createVoiceoverAndRender(env, user, String(script.id));
        console.log('RantLoop auto-render creation result', script.id, JSON.stringify(result));
        if (result?.video_id) {
          await db(env, 'videos?id=eq.' + encodeURIComponent(String(result.video_id)) + '&user_id=eq.' + encodeURIComponent(user.id), {
            method: 'PATCH', headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ scheduled_auto_publish: true }),
          });
        }
        console.log('Scheduled RantLoop render', user.id, script.id, result?.status || 'started');
        break;
      }
    } catch (error) {
      console.error('Scheduled RantLoop rendering failed for user', user.id,
        error instanceof Error ? error.message : String(error));
    }
  }
}

async function autoPublishScheduled(env: Env): Promise<void> {
  const slotStart = currentIstSlotStart();
  if (!slotStart) return;
  const settings = await db(env, 'automation_settings?select=user_id&enabled=eq.true&auto_publish=eq.true&limit=100');
  for (const setting of settings || []) {
    const user: User = { id: String(setting.user_id) };
    try {
      const videos = await db(env, 'videos?select=id,script_id,storage_key,status&user_id=eq.' +
        encodeURIComponent(user.id) + '&scheduled_auto_publish=eq.true&created_at=gte.' + encodeURIComponent(slotStart) +
        '&status=eq.rendered&order=created_at.asc&limit=5');
      let selected = false;
      for (const video of videos || []) {
        const jobs = await db(env, 'publishing_jobs?select=platform,status,external_id&user_id=eq.' +
          encodeURIComponent(user.id) + '&video_id=eq.' + encodeURIComponent(video.id));
        const succeeded = new Set((jobs || []).filter((job: any) => job.status === 'succeeded').map((job: any) => job.platform));
        if (succeeded.has('youtube') && succeeded.has('instagram')) continue;
        // One rendered video per scheduled slot. Existing successful jobs are idempotently skipped.
        for (const platform of ['youtube', 'instagram'] as const) {
          try {
            const outcome = await publishVideo(env, user, video.id, platform);
            console.log('Scheduled RantLoop publish', user.id, video.id, platform, outcome?.[platform]?.status || 'started');
          } catch (error) {
            console.error('Scheduled RantLoop publish failed', user.id, video.id, platform,
              error instanceof Error ? error.message : String(error));
          }
        }
        selected = true;
        break;
      }
      if (!selected) console.log('No eligible rendered RantLoop video for scheduled publish', user.id);
    } catch (error) {
      console.error('Scheduled RantLoop publishing failed for user', user.id,
        error instanceof Error ? error.message : String(error));
    }
  }
}

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const tasks: Promise<unknown>[] = [
      processInstagramContainers(env),
      cleanupExpiredMedia(env),
      recoverStaleRenderJobs(env),
    ];
    // Cloudflare cron is UTC. Render once at the start of each IST slot;
    // the five-minute trigger retries publishing when the render callback lands.
    if (controller.cron === '*/5 * * * *') {
      tasks.push(autoRenderScheduled(env));
    }
    if (controller.cron === '*/5 * * * *') {
      tasks.push(autoPublishScheduled(env));
    }
    ctx.waitUntil(Promise.all(tasks));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204 });

    try {
      if (request.method === 'GET' && url.pathname === '/api/health') {
        const names = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY', 'CREDENTIAL_ENCRYPTION_KEY',
          'GITHUB_TOKEN', 'GITHUB_OWNER', 'GITHUB_REPO', 'RENDER_CALLBACK_SECRET',
          'B2_ENDPOINT', 'B2_REGION', 'B2_BUCKET_NAME', 'B2_KEY_ID', 'B2_APPLICATION_KEY'];
        return json({ ok: true, service: 'rantloop-worker', time: new Date().toISOString(),
          config: Object.fromEntries(names.map((name) => [name, Boolean((env as any)[name])])), b2_configured: names.slice(-5).every((name) => Boolean((env as any)[name])) });
      }

      if (request.method === 'GET' && url.pathname === '/api/youtube/callback') {
        return await finishYoutubeOAuth(request, env);
      }

      if (url.pathname.startsWith('/api/')) {
        const user = await authenticate(request, env);

        if (request.method === 'POST' && url.pathname === '/api/youtube/connect') {
          return await startYoutubeOAuth(request, env, user, await request.json());
        }

        if (request.method === 'GET' && url.pathname === '/api/credentials') {
          const rows = await db(env, 'provider_credentials?select=provider,masked_hint,status,last_tested_at&user_id=eq.' + encodeURIComponent(user.id));
          return json({ credentials: (rows || []).filter((row: any) => ['fish_audio', 'fish_audio_voice', 'youtube', 'instagram'].includes(row.provider)) });
        }

        if (request.method === 'POST' && url.pathname === '/api/instagram/test') {
          const result = await testInstagramConnection(env, user.id);
          return json({ ok: true, ...result });
        }

        if (request.method === 'POST' && url.pathname === '/api/credentials') {
          const input: any = await request.json();
          const provider = String(input.provider || '');
          const secret = String(input.secret || '').trim();
          if (!['fish_audio', 'fish_audio_voice', 'youtube', 'instagram'].includes(provider)) return json({ error: 'Unsupported credential type.' }, 400);
          if (secret.length < 6 || secret.length > 4096) return json({ error: 'Enter a valid credential value.' }, 400);
          await saveCredential(env, user.id, provider, secret);
          return json({ ok: true, provider, masked_hint: maskSecret(secret) });
        }

        const assetFileMatch = url.pathname.match(/^\/api\/assets\/(sfx_assets|meme_assets)\/([0-9a-f-]{36})\/file$/i);
        if (request.method === 'GET' && assetFileMatch) {
          return await getAssetFile(env, user, assetFileMatch[1], assetFileMatch[2]);
        }

        if (request.method === 'POST' && url.pathname === '/api/assets/multipart') {
          return await multipartAsset(request, env, user, url);
        }

        if (request.method === 'POST' && url.pathname === '/api/assets/manage') {
          return await manageAsset(env, user, await request.json());
        }

        const videoFileMatch = url.pathname.match(/^\/api\/videos\/([0-9a-f-]{36})\/file$/i);
        if (request.method === 'GET' && videoFileMatch) {
          return await getVideoFile(env, user, videoFileMatch[1]);
        }
        const voiceoverFileMatch = url.pathname.match(/^\/api\/voiceovers\/([0-9a-f-]{36})\/file$/i);
        if (request.method === 'GET' && voiceoverFileMatch) {
          return await getVoiceoverFile(env, user, voiceoverFileMatch[1]);
        }

        if (request.method === 'POST' && url.pathname === '/api/render') {
          const input: any = await request.json();
          if (!/^[0-9a-f-]{36}$/i.test(String(input.video_id || ''))) return json({ error: 'A valid video_id is required.' }, 400);
          const result = await rerenderExistingVideo(env, user, input.video_id);
          return json({ ok: true, ...result }, 202);
        }

        if (request.method === 'POST' && url.pathname === '/api/publish') {
          const input: any = await request.json();
          if (!/^[0-9a-f-]{36}$/i.test(String(input.video_id || ''))) return json({ error: 'A valid video_id is required.' }, 400);
          if (!['youtube', 'instagram'].includes(String(input.platform || ''))) return json({ error: 'Choose youtube or instagram as the publishing platform.' }, 400);
          const results = await publishVideo(env, user, input.video_id, input.platform);
          return json({ ok: true, results }, 202);
        }

        const scriptDeleteMatch = url.pathname.match(/^\/api\/scripts\/([0-9a-f-]{36})$/i);
        if (request.method === 'DELETE' && scriptDeleteMatch) {
          const scriptId = scriptDeleteMatch[1];
          const scripts = await db(env, 'scripts?select=id&user_id=eq.' + encodeURIComponent(user.id) +
            '&id=eq.' + encodeURIComponent(scriptId));
          if (!scripts?.[0]) return json({ error: 'Script not found.' }, 404);
          const voiceovers = await db(env, 'voiceovers?select=id,status,storage_key&user_id=eq.' +
            encodeURIComponent(user.id) + '&script_id=eq.' + encodeURIComponent(scriptId));
          if ((voiceovers || []).some((item: any) => item.status === 'running')) {
            return json({ error: 'A voiceover is still generating. Wait for it to finish before deleting this script.' }, 409);
          }
          const videos = await db(env, 'videos?select=id,storage_key&user_id=eq.' +
            encodeURIComponent(user.id) + '&script_id=eq.' + encodeURIComponent(scriptId));
          for (const item of voiceovers || []) {
            const key = String(item.storage_key || '');
            if (key.startsWith('voiceovers/' + user.id + '/') && key.endsWith('.mp3')) {
              await b2Delete(env, key);
              await b2Delete(env, key.replace(/\.mp3$/, '.captions.json'));
            }
          }
          for (const item of videos || []) {
            const key = String(item.storage_key || '');
            if (key.startsWith('videos/' + user.id + '/') && key.endsWith('.mp4')) await b2Delete(env, key);
          }
          await db(env, 'scripts?id=eq.' + encodeURIComponent(scriptId) + '&user_id=eq.' + encodeURIComponent(user.id), {
            method: 'DELETE', headers: { Prefer: 'return=minimal' },
          });
          return json({ ok: true, deleted: true });
        }

        if (request.method === 'POST' && url.pathname === '/api/voiceovers/regenerate') {
          const input: any = await request.json();
          if (!/^[0-9a-f-]{36}$/i.test(String(input.script_id || ''))) return json({ error: 'A valid script_id is required.' }, 400);
          await deleteVoiceoversForScript(env, user, input.script_id);
          const result = await createVoiceoverAndRender(env, user, input.script_id, true);
          return json({ ok: true, ...result }, 202);
        }

        if (request.method === 'DELETE' && /^\/api\/voiceovers\/[0-9a-f-]{36}$/i.test(url.pathname)) {
          const voiceoverId = url.pathname.split('/')[3];
          const rows = await db(env, 'voiceovers?select=id,script_id,status,storage_key&user_id=eq.' +
            encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(voiceoverId));
          const voiceover = rows?.[0];
          if (!voiceover) return json({ error: 'Voiceover not found.' }, 404);
          if (voiceover.status === 'running') return json({ error: 'This voiceover is still generating. Try again when it finishes.' }, 409);
          const linkedVideos = await db(env, 'videos?select=id&user_id=eq.' + encodeURIComponent(user.id) +
            '&voiceover_id=eq.' + encodeURIComponent(voiceover.id));
          for (const video of linkedVideos || []) {
            await db(env, 'videos?id=eq.' + encodeURIComponent(video.id) + '&user_id=eq.' + encodeURIComponent(user.id), {
              method: 'PATCH', headers: { Prefer: 'return=minimal' },
              body: JSON.stringify({ voiceover_id: null, status: 'failed', storage_key: null, error: 'Voiceover was deleted. Generate a new voiceover before rendering.' }),
            });
          }
          const key = String(voiceover.storage_key || '');
          if (key.startsWith('voiceovers/' + user.id + '/') && key.endsWith('.mp3')) {
            await b2Delete(env, key);
            await b2Delete(env, key.replace(/\.mp3$/, '.captions.json'));
          }
          await db(env, 'voiceovers?id=eq.' + encodeURIComponent(voiceover.id) + '&user_id=eq.' + encodeURIComponent(user.id), {
            method: 'DELETE', headers: { Prefer: 'return=minimal' },
          });
          return json({ ok: true, deleted: true });
        }

        if (request.method === 'POST' && url.pathname === '/api/generate/voiceover') {
          const input: any = await request.json();
          if (!/^[0-9a-f-]{36}$/i.test(String(input.script_id || ''))) return json({ error: 'A valid script_id is required.' }, 400);
          const result = await createVoiceoverAndRender(env, user, input.script_id);
          return json({ ok: true, ...result }, 202);
        }
      }

      if (request.method === 'POST' && url.pathname === '/api/render/callback') {
        if (!env.RENDER_CALLBACK_SECRET || request.headers.get('X-RantLoop-Callback') !== env.RENDER_CALLBACK_SECRET) {
          return json({ error: 'Unauthorized callback.' }, 401);
        }
        const input: any = await request.json();
        if (!/^[0-9a-f-]{36}$/i.test(String(input.job_id || ''))) return json({ error: 'Invalid job_id.' }, 400);
        const jobs = await db(env, 'render_jobs?select=id,video_id,user_id&id=eq.' + encodeURIComponent(input.job_id));
        const job = jobs?.[0];
        if (!job) return json({ error: 'Render job not found.' }, 404);
        const expectedKey = 'videos/' + job.user_id + '/' + job.video_id + '.mp4';
        const fileExists = Boolean(input.storage_key === expectedKey && await b2ObjectExists(env, expectedKey));
        const succeeded = input.status === 'succeeded' && fileExists;
        const status = succeeded ? 'succeeded' : 'failed';
        await db(env, 'render_jobs?id=eq.' + encodeURIComponent(job.id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status, error: succeeded ? null : String(input.error || 'Render failed').slice(0, 500) }),
        });
        await db(env, 'videos?id=eq.' + encodeURIComponent(job.video_id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: succeeded ? 'rendered' : 'failed', storage_key: succeeded ? expectedKey : null,
            error: succeeded ? null : String(input.error || 'Render failed or output file was not found in Backblaze B2.').slice(0, 500) }),
        });
        return json({ ok: true, status });
      }

      return json({ error: 'not_found' }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected server error.';
      const status = /sign in|session is invalid/i.test(message) ? 401 : /Server configuration missing: B2_|not configured yet|Backblaze B2 is not configured|Connect .* in Settings/i.test(message) ? 409 : 500;
      return json({ error: message }, status);
    }
  },
};
