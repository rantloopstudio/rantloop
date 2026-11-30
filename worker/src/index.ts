// RantLoop Worker: Phase 1 exposes a health check only.
// Credential, job and publishing routes are added in later phases.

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
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/api/health') {
      // Report which required config is present, never the values.
      const required = [
        'SUPABASE_URL',
        'SUPABASE_PUBLISHABLE_KEY',
        'SUPABASE_SECRET_KEY',
        'CREDENTIAL_ENCRYPTION_KEY',
        'GITHUB_TOKEN',
        'GITHUB_OWNER',
        'GITHUB_REPO',
        'GITHUB_WORKFLOW',
        'GITHUB_BRANCH',
      ] as const;
      const config = Object.fromEntries(required.map((k) => [k, Boolean(env[k])]));
      return json({ ok: true, service: 'rantloop-worker', time: new Date().toISOString(), config });
    }

    return json({ error: 'not_found' }, 404);
  },
};
