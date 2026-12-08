# Answer check for AI assistants

Check whether an AI assistant's answer is grounded in the source passages it was allowed to use.

- **Live tool (free, 6 languages, nothing stored):** https://tiagoperes.com/answer-check/
- **Companion guide:** [How to Tell If Your Assistant Is Right Nine Times in Ten](https://tiagoperes.com/blog/how-to-tell-if-your-assistant-is-right-nine-times-in-ten/)

## What it does

Given a user question, the assistant's reply, and the retrieved source passages, `answer-check`:

1. Splits the assistant's reply into atomic factual claims (up to 12 claims).
2. Grades each claim strictly against `<sources>` alone as `supported`, `unsupported`, or `contradicted`, with a short plain-language evidence sentence.
3. Computes the grounding score deterministically in code (`Math.round((supported / total) * 100)`) instead of asking the language model to invent a percentage.
4. Treats all user inputs as untrusted data inside delimited tags (`<question>`, `<answer>`, `<sources>`).

## Quickstart (CLI)

Requires Node.js 20+ and an Anthropic API key.

```bash
npm install
ANTHROPIC_API_KEY=sk-ant-... node src/cli.mjs --example
```

Or pass your own JSON file (`{ "question": "...", "answer": "...", "sources": "..." }`):

```bash
ANTHROPIC_API_KEY=sk-ant-... node src/cli.mjs path/to/sample.json
```

## Library usage

```js
import { checkAnswer } from "./src/core.mjs";

const result = await checkAnswer({
  apiKey: process.env.ANTHROPIC_API_KEY,
  question: "What is your refund policy for EU business customers?",
  answer: "EU business customers can request a full refund within 30 days.",
  sources: "Standard orders may be returned unused within 14 days of delivery.",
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

## Cloudflare Worker endpoint

`src/worker.mjs` exposes a minimal `POST /check` Worker handler with:

- Same-origin validation (optional `ALLOWED_ORIGIN` env var)
- Per-IP rate limiting binding (`TOOL_LIMIT`)
- Optional Cloudflare Turnstile verification (`TURNSTILE_SECRET`)
- Strict payload size bounds (`25 KB`) and `Cache-Control: no-store`

## Tests

```bash
npm test
```

## License

MIT
