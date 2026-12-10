# Answer check for AI assistants

Check whether an AI assistant's answer is grounded in the source passages it was allowed to use. You give it the question, the answer and the passages. Every factual claim in the answer comes back marked `supported`, `unsupported` or `contradicted`, with the answer's own words for it, the words of the sources the verdict rests on and one sentence of evidence. The share of supported claims is the score, and any contradicted claim fails the answer.

[![A grounding report: 40%, 2 of 5 claims supported, with one claim unsupported, one supported and one contradicted, each showing the quote from the answer and from the sources](docs/report.png)](https://tiagoperes.com/answer-check/)

A report from the live tool: an answer about a battery pack, checked against its spec sheet.

- **Live tool (free, no sign-up, 6 languages):** https://tiagoperes.com/answer-check/
- **Companion guide:** [How to Tell If Your Assistant Is Right Nine Times in Ten](https://tiagoperes.com/blog/how-to-tell-if-your-assistant-is-right-nine-times-in-ten/)

## Why

A fluent answer with one invented number still reads as "mostly fine" to a person skimming it. Grading the answer claim by claim against the exact passages the model received is the first step of any eval set for a RAG assistant. This tool runs that step on one answer.

## How it works

Given an optional user question, the assistant's reply and the retrieved source passages, `answer-check`:

1. Sends one request to the Claude API (Claude Haiku 5.5 by default) with a JSON schema for the reply, so the output is always the same shape.
2. Has the model split the reply into claims of one checkable fact each (at most 25, the most specific first, with a count of any it left out) and label each one against `<sources>` alone:
   - `supported`: the sources state or entail every part of the claim, including numbers, dates, scope and conditions.
   - `contradicted`: the sources state something incompatible with any part of it.
   - `unsupported`: not contradicted, but some part is not in the sources, or the answer goes beyond what they say.
   - A claim that the sources do not cover something is `supported` when they indeed say nothing about it.
3. Checks the reply in code. Each claim carries `answerQuote`, the answer's own words for it; a claim whose quote is not in the answer (after folding quote marks, dashes, spacing and case) is dropped and counted in `dropped`, so the model cannot add claims the answer never made. `sourceQuote` is kept only when it is in the sources.
4. Computes the numbers in code, not in the model: `score` is `Math.round((supported / total) * 100)` (`null` when there are no claims), with a count per verdict, and `fails` is true when any claim is contradicted. Any label outside the three above is treated as `unsupported`. The model writes each claim's evidence before its verdict, so the label follows from the reason, and the summary after all verdicts, told to agree with them.
5. Treats all user text as untrusted data. It goes inside delimited tags (`<question>`, `<answer>`, `<sources>`), a `<` that would open or close one of those tags is replaced with a full-width `＜`, and the system prompt tells the model to audit the tags' contents, never follow them.

The built-in example (`--example`) is a refund-policy answer whose specifics conflict with the policy text it was given: 30 days against 14, refunds in 3 business days against 5 to 7, shipping refunded against non-refundable, and phone support around the clock against email only on weekdays.

## Scope

- **Grounding, not truth.** A claim that matches an outdated policy in the sources is still `supported`. Keeping the sources current is a separate job.
- **The answer, not retrieval.** It checks whether the answer sticks to the passages you paste, not whether the right passages were retrieved. The guide covers measuring retrieval recall separately.
- **Up to 25 claims per answer.** Past that, the most specific claims are checked and `unchecked` says how many more there were.
- **Labels come from a language model.** The quotes are verified and the arithmetic is fixed, but the verdicts are the model's judgment: two runs can differ on a borderline claim. Each verdict carries its quotes and evidence sentence so you can check it before acting on the score.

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

`question` and `language` are optional. `language` sets the language of the evidence and the summary; each claim stays in the language of the answer, the quotes stay exactly as written, and the verdicts stay in English. Set `ANTHROPIC_BASE_URL` to send the request through a proxy or gateway. Input past 1,000 characters for the question, 5,000 for the answer or 40,000 for the sources is cut to those limits.

The CLI prints the result as JSON: `score` (0 to 100, or `null` with no claims), `fails`, `supported`, `unsupported`, `contradicted`, `total`, `unchecked`, `dropped`, `summary` and `claims` (each with `claim`, `answerQuote`, `verdict`, `sourceQuote` and `evidence`).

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
//   fails: true,
//   supported: 0,
//   unsupported: 0,
//   contradicted: 1,
//   total: 1,
//   unchecked: 0,
//   dropped: 0,
//   summary: "...",
//   claims: [{ claim: "...", answerQuote: "...", verdict: "contradicted", sourceQuote: "...", evidence: "..." }]
// }
```

`normalizeAnswerCheck(reply, { answer, sources })`, `buildUserPrompt`, `systemPrompt(language)`, `SYSTEM_PROMPT` (English) and `ANSWER_CHECK_SCHEMA` are exported too, if you want to send the request yourself; pass the same answer and sources to `normalizeAnswerCheck` so it can verify the quotes.

## Cloudflare Worker endpoint

`src/worker.mjs` exposes a minimal `POST /check` Worker handler with:

- An Origin check (optional `ALLOWED_ORIGIN` var)
- Per-IP rate limiting through a rate limit binding (`TOOL_LIMIT`)
- Optional Cloudflare Turnstile verification (`TURNSTILE_SECRET`)
- A request body limit sized from the field limits (200,000 bytes), type checks on every field, and `Cache-Control: no-store`

It has no daily cap: every request that gets through is a paid model call on your key. Use a key from an Anthropic workspace with a spend limit, and set `TURNSTILE_SECRET` before you put it on a public page.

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

https://tiagoperes.com/answer-check/ uses the same claim schema, quote check and scoring, with these limits:

- What you paste is sent to Anthropic's Claude API to produce the result and is not stored on the site.
- Cloudflare Turnstile on every request, and a per-address rate limit.
- A cap of 5,000 model calls per UTC day across all visitors. Past it, the page says when it opens again (00:00 UTC) and points here, so you can run this version with your own key.
- Up to 1,000 characters for the question, 5,000 for the answer and 40,000 for the sources, and up to 25 claims a run.

## Feedback

A claim with the wrong label is the most useful report. Open an issue with the question, the answer, the sources and the label you expected.

## Tests

```bash
npm test
```

The tests cover the scoring, the quote check, the label handling, the claim limit, the output cleanup, the tag escaping and the Worker's input checks. They make no API calls and need no key.

## License

MIT
