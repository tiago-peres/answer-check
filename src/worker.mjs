/**
 * Minimal Cloudflare Worker exposing POST /check with origin validation,
 * per-IP rate limiting, and optional Cloudflare Turnstile verification.
 *
 * It has no daily cap: every request that passes these checks is a paid
 * model call on your key. Use a key from an Anthropic workspace with a spend
 * limit, and set TURNSTILE_SECRET before you put it on a public page.
 */
import { LIMITS, checkAnswer } from "./core.mjs";

/**
 * Largest request body accepted, in bytes: every field full to its limit at
 * four bytes a character (UTF-8 needs up to three for most scripts, and JSON
 * escaping adds more), plus room for the Turnstile token.
 */
export const MAX_BODY_BYTES = 4 * (LIMITS.question + LIMITS.answer + LIMITS.sources) + 16_000;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });

const text = (v) => (typeof v === "string" ? v : "");

/**
 * "ok", "fail" (no token or a refused one) or "down" (siteverify did not
 * answer). With TURNSTILE_SECRET set, only "ok" lets a request through.
 */
async function verifyTurnstile(secret, token, ip) {
  if (!secret) return "ok";
  if (!token) return "fail";
  try {
    const form = new URLSearchParams({ secret, response: token });
    if (ip && ip !== "unknown") form.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return "down";
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return "down";
    return data.success === true ? "ok" : "fail";
  } catch {
    return "down";
  }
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

    const declared = Number(request.headers.get("Content-Length") || 0);
    if (declared > MAX_BODY_BYTES) return json({ error: "Payload too large" }, 413);
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return json({ error: "Payload too large" }, 413);
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Invalid JSON" }, 400);
    }

    const turnstile = await verifyTurnstile(env.TURNSTILE_SECRET, text(body.turnstileToken), ip);
    if (turnstile === "fail") return json({ error: "Turnstile verification failed" }, 403);
    if (turnstile === "down") return json({ error: "Turnstile unavailable" }, 503);

    if (!env.ANTHROPIC_API_KEY) return json({ error: "Service unavailable" }, 503);
    if (!text(body.answer).trim() || !text(body.sources).trim()) {
      return json({ error: "Both answer and sources are required" }, 400);
    }

    try {
      const result = await checkAnswer({
        apiKey: env.ANTHROPIC_API_KEY,
        baseURL: env.ANTHROPIC_BASE_URL,
        question: text(body.question),
        answer: text(body.answer),
        sources: text(body.sources),
        language: text(body.language) || "English",
      });
      return json(result, 200);
    } catch {
      return json({ error: "Upstream model error" }, 502);
    }
  },
};
