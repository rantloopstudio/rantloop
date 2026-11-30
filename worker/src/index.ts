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
  MEDIA?: R2Bucket;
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

async function db(env: Env, path: string, init: RequestInit = {}): Promise<any> {
  const key = required(env.SUPABASE_SECRET_KEY, 'SUPABASE_SECRET_KEY');
  const response = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/' + path, {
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
  const response = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/user', {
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

async function uploadAsset(request: Request, env: Env, user: User, url: URL): Promise<Response> {
  if (!env.MEDIA) return json({ error: 'R2 storage is not connected. Attach the MEDIA bucket binding first.' }, 409);
  const kind = url.searchParams.get('kind');
  if (kind !== 'footage_assets' && kind !== 'music_assets') return json({ error: 'Choose footage_assets or music_assets.' }, 400);
  const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  const allowed = kind === 'footage_assets'
    ? ['video/mp4', 'video/webm', 'video/quicktime']
    : ['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/aac', 'audio/ogg'];
  if (!allowed.includes(contentType)) return json({ error: 'Unsupported file type: ' + contentType }, 415);
  const length = Number(request.headers.get('Content-Length') || 0);
  if (!length || length > 90 * 1024 * 1024) return json({ error: 'Upload must be between 1 byte and 90 MB.' }, 413);
  if (!request.body) return json({ error: 'Upload body is empty.' }, 400);
  const originalName = (url.searchParams.get('name') || 'upload').slice(0, 180);
  const safeName = originalName.normalize('NFKC').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '').slice(-100) || 'upload';
  const key = 'assets/' + user.id + '/' + kind + '/' + crypto.randomUUID() + '-' + safeName;
  await env.MEDIA.put(key, request.body, { httpMetadata: { contentType } });
  try {
    const rows = await db(env, kind, {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ user_id: user.id, r2_key: key, original_name: originalName, enabled: true }),
    });
    if (!rows?.[0]) throw new Error('Asset metadata was not saved.');
    return json({ ok: true, asset: rows[0] }, 201);
  } catch (error) {
    await env.MEDIA.delete(key).catch(() => null);
    throw error;
  }
}

async function manageAsset(env: Env, user: User, input: any): Promise<Response> {
  if (!env.MEDIA) return json({ error: 'R2 storage is not connected.' }, 409);
  const kind = input.kind;
  const id = String(input.id || '');
  if (!['footage_assets', 'music_assets'].includes(kind) || !/^[0-9a-f-]{36}$/i.test(id)) {
    return json({ error: 'Invalid asset request.' }, 400);
  }
  const rows = await db(env, kind + '?select=id,r2_key,enabled&user_id=eq.' + encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(id));
  const asset = rows?.[0];
  if (!asset) return json({ error: 'Asset not found.' }, 404);
  if (input.action === 'toggle') {
    const updated = await db(env, kind + '?user_id=eq.' + encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(id), {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ enabled: input.enabled === true }),
    });
    return json({ ok: true, asset: updated?.[0] || null });
  }
  if (input.action === 'delete') {
    if (!asset.r2_key.startsWith('assets/' + user.id + '/' + kind + '/')) return json({ error: 'Asset path validation failed.' }, 403);
    await env.MEDIA.delete(asset.r2_key);
    await db(env, kind + '?user_id=eq.' + encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
    return json({ ok: true });
  }
  return json({ error: 'Unknown asset action.' }, 400);
}

async function getVideoFile(env: Env, user: User, videoId: string): Promise<Response> {
  if (!env.MEDIA) return json({ error: 'R2 storage is not connected.' }, 409);
  const rows = await db(env, 'videos?select=id,r2_key,script_id&user_id=eq.' + encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(videoId));
  const video = rows?.[0];
  if (!video?.r2_key || !video.r2_key.startsWith('videos/' + user.id + '/')) return json({ error: 'Rendered video not found.' }, 404);
  const object = await env.MEDIA.get(video.r2_key);
  if (!object) return json({ error: 'Rendered video file is missing from R2.' }, 404);
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType || 'video/mp4',
      'Content-Length': String(object.size),
      'Content-Disposition': 'attachment; filename="rantloop-' + video.id + '.mp4"',
      'Cache-Control': 'private, no-store',
    },
  });
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseJsonText(value: string): any {
  const cleaned = value.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Gemini returned an invalid script format. Please try again.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function generateScript(env: Env, user: User, input: any): Promise<any> {
  const topic = String(input.topic || '').trim().slice(0, 500);
  const tone = String(input.tone || 'Funny + relatable').slice(0, 80);
  const length = String(input.length || '30–40 seconds').slice(0, 40);
  if (topic.length < 8) throw new Error('Give the video idea a little more detail (at least 8 characters).');
  const apiKey = await readCredential(env, user.id, 'gemini');
  const prompt = [
    'Write one original short-form Roblox rant/storytime script for a general audience.',
    'Idea: ' + topic,
    'Tone: ' + tone,
    'Target length: ' + length + '. Aim for 70–105 spoken words, adjusted to the requested length.',
    'Make the first sentence a strong hook. Keep it conversational, funny and natural to say aloud.',
    'Do not include stage directions, timestamps, hashtags, camera directions, or copyrighted catchphrases.',
    'Return ONLY valid JSON with keys: title, hook, narration, closing_line, caption_text.',
    'caption_text must equal narration. narration should be a complete spoken script, with a clear ending.',
  ].join('\n');
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      model: 'gemini-3.8-flash',
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            hook: { type: 'string' },
            narration: { type: 'string' },
            closing_line: { type: 'string' },
            caption_text: { type: 'string' },
          },
          required: ['title', 'hook', 'narration', 'closing_line', 'caption_text'],
        },
      },
    }),
  });
  const result: any = await response.json();
  if (!response.ok) throw new Error(result?.error?.message || 'Gemini script generation failed (' + response.status + ').');
  const text = result?.steps?.find((step: any) => step.type === 'model_output')?.content?.map((part: any) => part.text || '').join('');
  const parsed = parseJsonText(text || '');
  for (const field of ['title', 'hook', 'narration', 'closing_line']) {
    if (typeof parsed[field] !== 'string' || !parsed[field].trim()) throw new Error('Gemini returned an incomplete script. Please retry.');
  }
  const narration = parsed.narration.trim();
  const hash = await sha256(narration.toLowerCase().replace(/\s+/g, ' '));
  const rows = await db(env, 'scripts?on_conflict=user_id,content_hash', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify({
      user_id: user.id, topic, title: parsed.title.trim().slice(0, 160),
      hook: parsed.hook.trim(), narration, closing_line: parsed.closing_line.trim(),
      caption_text: narration, content_hash: hash, status: 'draft',
    }),
  });
  if (!rows?.length) throw new Error('This script is too similar to one already saved. Try a different angle.');
  return rows[0];
}

async function generateTopic(env: Env, userId: string): Promise<string> {
  const apiKey = await readCredential(env, userId, 'gemini');
  const recent = await db(env, 'scripts?select=topic&user_id=eq.' + encodeURIComponent(userId) + '&order=created_at.desc&limit=25');
  const prompt = [
    'Create one fresh, specific, relatable Roblox rant/storytime idea for a 25–45 second short video.',
    'Return only JSON with one string field named topic.',
    'Avoid repeating these recent topics: ' + (recent || []).map((row: any) => row.topic).join(' | '),
    'Prefer funny everyday Roblox experiences, friend-group situations, game mechanics, trading misunderstandings, obbies, updates, or chaotic server moments.',
    'Do not use dangerous challenges, bullying, slurs, sexual content, real-person targeting, or instructions for rule-breaking.',
  ].join('\n');
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      model: 'gemini-3.8-flash',
      input: prompt,
      response_format: {
        type: 'text', mime_type: 'application/json',
        schema: { type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'] },
      },
    }),
  });
  const result: any = await response.json();
  if (!response.ok) throw new Error(result?.error?.message || 'Gemini topic generation failed (' + response.status + ').');
  const output = result?.steps?.find((step: any) => step.type === 'model_output')?.content?.map((part: any) => part.text || '').join('');
  const parsed = parseJsonText(output || '');
  const topic = String(parsed.topic || '').trim().slice(0, 500);
  if (topic.length < 12) throw new Error('Gemini returned an invalid topic idea.');
  return topic;
}

async function runScheduler(env: Env): Promise<void> {
  const settings = await db(env, 'automation_settings?select=user_id,daily_target,schedule_times&enabled=eq.true');
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const value = (name: string) => parts.find((part) => part.type === name)?.value || '';
  const runDate = value('year') + '-' + value('month') + '-' + value('day');
  const currentMinute = Number(value('hour')) * 60 + Number(value('minute'));
  for (const setting of settings || []) {
    const target = Math.max(0, Math.min(5, Number(setting.daily_target || 0)));
    const slots: string[] = (setting.schedule_times || []).slice(0, target);
    for (let index = 0; index < slots.length; index++) {
      const match = /^(\d{2}):(\d{2})$/.exec(slots[index]);
      if (!match) continue;
      const slotMinute = Number(match[1]) * 60 + Number(match[2]);
      if (currentMinute < slotMinute || currentMinute - slotMinute > 5) continue;
      const inserted = await db(env, 'scheduled_jobs?on_conflict=user_id,run_date,slot_index', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify({
          user_id: setting.user_id, run_date: runDate, slot_index: index,
          scheduled_at: now.toISOString(), status: 'pending',
        }),
      });
      const scheduled = inserted?.[0];
      if (!scheduled) continue;
      try {
        const assets = await db(env, 'footage_assets?select=id&user_id=eq.' + encodeURIComponent(setting.user_id) + '&enabled=eq.true&limit=1');
        if (!assets?.length) throw new Error('Upload at least one enabled gameplay clip before enabling automatic production.');
        const topic = await generateTopic(env, setting.user_id);
        const script = await generateScript(env, { id: setting.user_id }, { topic, tone: 'Funny + relatable', length: '30–40 seconds' });
        const result = await createVoiceoverAndRender(env, { id: setting.user_id }, script.id);
        await db(env, 'scheduled_jobs?id=eq.' + encodeURIComponent(scheduled.id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'done', video_id: result.video_id, error: null }),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Scheduled generation failed.';
        await db(env, 'scheduled_jobs?id=eq.' + encodeURIComponent(scheduled.id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'failed', attempts: 1, error: message.slice(0, 500) }),
        }).catch(() => null);
      }
    }
  }
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function createVoiceoverAndRender(env: Env, user: User, scriptId: string): Promise<any> {
  if (!env.MEDIA) throw new Error('R2 storage is not connected yet. Add the MEDIA R2 bucket binding before generating voiceovers.');
  const scripts = await db(env, 'scripts?select=id,user_id,title,narration&user_id=eq.' +
    encodeURIComponent(user.id) + '&id=eq.' + encodeURIComponent(scriptId));
  const script = scripts?.[0];
  if (!script) throw new Error('Script not found in your workspace.');
  const fishKey = await readCredential(env, user.id, 'fish_audio');
  const voiceId = await readCredential(env, user.id, 'fish_audio_voice');
  const voiceovers = await db(env, 'voiceovers', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ user_id: user.id, script_id: scriptId, provider: 'fish_audio', provider_voice_id: voiceId, status: 'running', attempts: 1 }),
  });
  const voiceover = voiceovers[0];
  try {
    const response = await fetch('https://api.fish.audio/v1/tts/stream/with-timestamp', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + fishKey, 'Content-Type': 'application/json', model: 's2-pro' },
      body: JSON.stringify({ text: script.narration, reference_id: voiceId, format: 'mp3', latency: 'balanced' }),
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
      const events = buffer.split('\n\n');
      buffer = events.pop() || '';
      for (const eventText of events) {
        const line = eventText.split('\n').find((part) => part.startsWith('data: '));
        if (!line) continue;
        const event = JSON.parse(line.slice(6));
        if (event.audio_base64) audioParts.push(decodeBase64(event.audio_base64));
        if (event.alignment) alignments.set(event.chunk_seq, {
          offset: event.chunk_audio_offset_sec || 0,
          segments: event.alignment.segments || [],
        });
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
    await env.MEDIA.put(audioKey, audio, { httpMetadata: { contentType: 'audio/mpeg' } });
    await env.MEDIA.put(captionsKey, JSON.stringify(segments), { httpMetadata: { contentType: 'application/json' } });
    const durationMs = Math.round(Math.max(...segments.map((s: any) => s.end)) * 1000);
    await db(env, 'voiceovers?id=eq.' + encodeURIComponent(voiceover.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ r2_key: audioKey, duration_ms: durationMs, character_count: script.narration.length, status: 'succeeded', error: null }),
    });
    const videos = await db(env, 'videos', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ user_id: user.id, script_id: scriptId, voiceover_id: voiceover.id, status: 'queued' }),
    });
    const video = videos[0];
    const idempotencyKey = await sha256(video.id + ':render:v1');
    const jobs = await db(env, 'render_jobs', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ user_id: user.id, video_id: video.id, idempotency_key: idempotencyKey, status: 'queued' }),
    });
    const job = jobs[0];
    const owner = required(env.GITHUB_OWNER, 'GITHUB_OWNER');
    const repository = required(env.GITHUB_REPO, 'GITHUB_REPO');
    const workflow = env.GITHUB_WORKFLOW || 'render-video.yml';
    const branch = env.GITHUB_BRANCH || 'main';
    const dispatch = await fetch('https://api.github.com/repos/' + owner + '/' + repository + '/actions/workflows/' + workflow + '/dispatches', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + required(env.GITHUB_TOKEN, 'GITHUB_TOKEN'),
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2026-03-10',
        'Content-Type': 'application/json',
        'User-Agent': 'RantLoop',
      },
      body: JSON.stringify({ ref: branch, inputs: { job_id: job.id, video_id: video.id, user_id: user.id } }),
    });
    if (!dispatch.ok) throw new Error('GitHub Actions dispatch failed (' + dispatch.status + '): ' + (await dispatch.text()).slice(0, 300));
    await db(env, 'render_jobs?id=eq.' + encodeURIComponent(job.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'dispatched', attempts: 1 }),
    });
    return { video_id: video.id, render_job_id: job.id, status: 'dispatched' };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Voiceover generation failed.';
    await db(env, 'voiceovers?id=eq.' + encodeURIComponent(voiceover.id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'failed', error: message.slice(0, 500) }),
    }).catch(() => null);
    throw error;
  }
}

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runScheduler(env));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204 });

    try {
      if (request.method === 'GET' && url.pathname === '/api/health') {
        const names = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY', 'CREDENTIAL_ENCRYPTION_KEY',
          'GITHUB_TOKEN', 'GITHUB_OWNER', 'GITHUB_REPO', 'RENDER_CALLBACK_SECRET'];
        return json({ ok: true, service: 'rantloop-worker', time: new Date().toISOString(),
          config: Object.fromEntries(names.map((name) => [name, Boolean((env as any)[name])])), r2_bound: Boolean(env.MEDIA) });
      }

      if (url.pathname.startsWith('/api/')) {
        const user = await authenticate(request, env);

        if (request.method === 'GET' && url.pathname === '/api/credentials') {
          const rows = await db(env, 'provider_credentials?select=provider,masked_hint,status,last_tested_at&user_id=eq.' + encodeURIComponent(user.id));
          return json({ credentials: rows || [] });
        }

        if (request.method === 'POST' && url.pathname === '/api/credentials') {
          const input: any = await request.json();
          const provider = String(input.provider || '');
          const secret = String(input.secret || '').trim();
          if (!['gemini', 'fish_audio', 'fish_audio_voice'].includes(provider)) return json({ error: 'Unsupported credential type.' }, 400);
          if (secret.length < 6 || secret.length > 4096) return json({ error: 'Enter a valid credential value.' }, 400);
          await saveCredential(env, user.id, provider, secret);
          return json({ ok: true, provider, masked_hint: maskSecret(secret) });
        }

        if (request.method === 'POST' && url.pathname === '/api/assets/upload') {
          return await uploadAsset(request, env, user, url);
        }

        if (request.method === 'POST' && url.pathname === '/api/assets/manage') {
          return await manageAsset(env, user, await request.json());
        }

        const videoFileMatch = url.pathname.match(/^\/api\/videos\/([0-9a-f-]{36})\/file$/i);
        if (request.method === 'GET' && videoFileMatch) {
          return await getVideoFile(env, user, videoFileMatch[1]);
        }

        if (request.method === 'POST' && url.pathname === '/api/generate/script') {
          const input: any = await request.json();
          const script = await generateScript(env, user, input);
          return json({ ok: true, script }, 201);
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
        const succeeded = input.status === 'succeeded' && typeof input.r2_key === 'string';
        const status = succeeded ? 'succeeded' : 'failed';
        await db(env, 'render_jobs?id=eq.' + encodeURIComponent(job.id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status, error: succeeded ? null : String(input.error || 'Render failed').slice(0, 500) }),
        });
        await db(env, 'videos?id=eq.' + encodeURIComponent(job.video_id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: succeeded ? 'rendered' : 'failed', r2_key: succeeded ? input.r2_key : null,
            error: succeeded ? null : String(input.error || 'Render failed').slice(0, 500) }),
        });
        return json({ ok: true, status });
      }

      return json({ error: 'not_found' }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected server error.';
      const status = /sign in|session is invalid/i.test(message) ? 401 : /not connected yet|Connect .* in Settings/i.test(message) ? 409 : 500;
      return json({ error: message }, status);
    }
  },
};
