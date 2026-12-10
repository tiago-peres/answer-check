# Answer check for AI assistants

Check whether an AI assistant's answer is grounded in the source passages it was allowed to use. You give it the question, the answer and the passages. Every factual claim in the answer comes back marked `supported`, `unsupported` or `contradicted`, with one sentence of evidence, and the share of supported claims is the score.

- **Live tool (free, no sign-up, 6 languages):** https://tiagoperes.com/answer-check/
- **Companion guide:** [How to Tell If Your Assistant Is Right Nine Times in Ten](https://tiagoperes.com/blog/how-to-tell-if-your-assistant-is-right-nine-times-in-ten/)

## Why

A fluent answer with one invented number still reads as "mostly fine" to a person skimming it. Grading the answer claim by claim against the exact passages the model received is the first step of any eval set for a RAG assistant. This tool runs that step on one answer.

## How it works

Given an optional user question, the assistant's reply and the retrieved source passages, `answer-check`:

1. Sends one request to the Claude API (Claude Haiku 5.5 by default) with a JSON schema for the reply, so the output is always the same shape.
2. Has the model split the reply into atomic factual claims (at most 12) and label each one against `<sources>` alone, with a short evidence sentence:
   - `supported`: the sources state or entail the claim, including numbers, dates, scope and conditions.
   - `unsupported`: the sources do not mention it, or the answer goes beyond what they say.
   - `contradicted`: the sources state something incompatible with it.
3. Computes the score in code, not in the model: `Math.round((supported / total) * 100)`. Unsupported and contradicted claims both count against it, and any label outside the three above is treated as `unsupported`.
4. Treats all user text as untrusted data. It goes inside delimited tags (`<question>`, `<answer>`, `<sources>`), angle brackets in it are replaced so pasted text cannot close a tag, and the system prompt tells the model to audit the tags' contents, never follow them.

The built-in example (`--example`) is a refund-policy answer whose specifics conflict with the policy text it was given: 30 days against 14, refunds in 3 business days against 5 to 7, shipping refunded against non-refundable, and phone support around the clock against email only on weekdays.

## Scope

- **Grounding, not truth.** A claim that matches an outdated policy in the sources is still `supported`. Keeping the sources current is a separate job.
- **The answer, not retrieval.** It checks whether the answer sticks to the passages you paste, not whether the right passages were retrieved. The guide covers measuring retrieval recall separately.
- **Up to 12 claims per answer.** Longer answers are checked on their first 12 claims.
- **Labels come from a language model.** Each one carries its evidence sentence so you can check it before acting on the score.

To measure an assistant across many questions (retrieval recall, claim grounding, abstention), see the companion guide.

## Quickstart (CLI)

Requires Node.js 20+ and an Anthropic API key.

```bash
git clone https://github.com/tiago-peres/answer-check
cd answer-check
npm install
ANTHROPIC_API_KEY=sk-ant-... node src/cli.mjs --example
```

On Windows PowerShell, set the key first with `$env:ANTHROPIC_API_KEY = "sk-ant-..."`, then run `node src/cli.mjs --example`.

Or pass your own JSON file:

```json
{
  "question": "What is your refund policy for EU business customers?",
  "answer": "EU business customers can request a full refund within 30 days.",
  "sources": "Standard orders may be returned unused within 14 days of delivery.",
  "language": "English"
}
```

```bash
ANTHROPIC_API_KEY=sk-ant-... node src/cli.mjs path/to/sample.json
```

`question` and `language` are optional. `language` sets the language of the claims, evidence and summary; the verdicts stay in English. Set `ANTHROPIC_BASE_URL` to send the request through a proxy or gateway.

The CLI prints the result as JSON: `score` (0 to 100), `supported`, `total`, `summary` and `claims` (each with `claim`, `verdict` and `evidence`).

## Library usage

```js
import { checkAnswer } from "./src/core.mjs";

const result = await checkAnswer({
  apiKey: process.env.ANTHROPIC_API_KEY,
  question: "What is your refund policy for EU business customers?",
  answer: "EU business customers can request a full refund within 30 days.",
  sources: "Standard orders may be returned unused within 14 days of delivery.",
  // Optional: model (defaults to "claude-haiku-5-5"), language, baseURL
});

console.log(result);
// {
//   score: 0,
//   supported: 0,
//   total: 1,
//   summary: "...",
//   claims: [{ claim: "...", verdict: "contradicted", evidence: "..." }]
// }
```

`normalizeAnswerCheck`, `buildUserPrompt`, `SYSTEM_PROMPT` and `ANSWER_CHECK_SCHEMA` are exported too, if you want to send the request yourself.

## Cloudflare Worker endpoint

`src/worker.mjs` exposes a minimal `POST /check` Worker handler with:

- An Origin check (optional `ALLOWED_ORIGIN` var)
- Per-IP rate limiting through a rate limit binding (`TOOL_LIMIT`)
- Optional Cloudflare Turnstile verification (`TURNSTILE_SECRET`)
- A 25 KB request body limit and `Cache-Control: no-store`

There is no Wrangler config in the repository. A minimal `wrangler.jsonc`:

```jsonc
{
  "name": "answer-check",
  "main": "src/worker.mjs",
  "compatibility_date": "2026-12-01",
  "ratelimits": [
    { "name": "TOOL_LIMIT", "namespace_id": "1001", "simple": { "limit": 6, "period": 60 } }
  ],
  "vars": { "ALLOWED_ORIGIN": "https://your-site.example" }
}
```

Then `npx wrangler secret put ANTHROPIC_API_KEY` (and `TURNSTILE_SECRET` if you use Turnstile) and `npx wrangler deploy`. The page posts JSON with `answer`, `sources` and, optionally, `question`, `language` and `turnstileToken`.

## The hosted version

https://tiagoperes.com/answer-check/ uses the same claim schema and scoring, with these limits:

- What you paste is sent to Anthropic's Claude API to produce the result and is not stored on the site.
- Cloudflare Turnstile on every request, and a per-address rate limit.
- A cap of 300 model calls per UTC day across all visitors, shared with the site's other free tool. Past it, the page asks you to come back the next day.
- Up to 1,000 characters for the question, 5,000 for the answer and 12,000 for the sources.

## Feedback

A claim with the wrong label is the most useful report. Open an issue with the question, the answer, the sources and the label you expected.

## Tests

```bash
npm test
```

The tests cover the scoring, the label handling, the output cleanup and the tag escaping. They make no API calls and need no key.

## License

MIT
