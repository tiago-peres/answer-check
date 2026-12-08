/**
 * Minimal Cloudflare Worker exposing POST /check with origin validation,
 * per-IP rate limiting, and optional Cloudflare Turnstile verification.
 */
import { checkAnswer } from "./core.mjs";

const MAX_BODY_BYTES = 25_000;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });

async function verifyTurnstile(secret, token, ip) {
  if (!secret) return true;
  if (!token) return false;
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret, response: token, remoteip: ip }),
  });
  if (!res.ok) return true;
  const data = await res.json().catch(() => ({}));
  return data.success === true;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/check") return json({ error: "Not found" }, 404);
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

    const origin = request.headers.get("Origin");
    if (env.ALLOWED_ORIGIN && origin && origin !== env.ALLOWED_ORIGIN) {
      return json({ error: "Forbidden origin" }, 403);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (env.TOOL_LIMIT) {
      const { success } = await env.TOOL_LIMIT.limit({ key: `answer-check:${ip}` });
      if (!success) return json({ error: "Rate limit exceeded" }, 429);
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json({ error: "Payload too large" }, 413);

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }

    const turnstileOk = await verifyTurnstile(env.TURNSTILE_SECRET, body.turnstileToken || "", ip);
    if (!turnstileOk) return json({ error: "Turnstile verification failed" }, 403);

    if (!env.ANTHROPIC_API_KEY) return json({ error: "Service unavailable" }, 503);
    if (!body.answer?.trim() || !body.sources?.trim()) {
      return json({ error: "Both answer and sources are required" }, 400);
    }

    try {
      const result = await checkAnswer({
        apiKey: env.ANTHROPIC_API_KEY,
        baseURL: env.ANTHROPIC_BASE_URL,
        question: body.question,
        answer: body.answer,
        sources: body.sources,
        language: body.language || "English",
      });
      return json(result, 200);
    } catch {
      return json({ error: "Upstream model error" }, 502);
    }
  },
};
