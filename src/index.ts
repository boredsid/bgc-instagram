import { handleWebhookVerification, handleWebhookEvent } from './ig-dm';

export interface Env {
  IG_VERIFY_TOKEN: string;
  IG_APP_SECRET: string;
  IG_ACCESS_TOKEN: string;
  ANTHROPIC_API_KEY: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/webhook' && request.method === 'GET') {
      return handleWebhookVerification(url, env);
    }
    if (url.pathname === '/webhook' && request.method === 'POST') {
      return handleWebhookEvent(request, env, ctx);
    }
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response('bgc-instagram ok', { status: 200 });
    }

    return new Response('Not found', { status: 404 });
  },
};
