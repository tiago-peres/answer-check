#!/usr/bin/env node
import fs from "node:fs";
import { EXAMPLE_CASE, checkAnswer } from "./core.mjs";

const arg = process.argv[2];

try {
  let input = EXAMPLE_CASE;
  if (arg && arg !== "--example") {
    try {
      input = JSON.parse(fs.readFileSync(arg, "utf8"));
    } catch (err) {
      throw new Error(`cannot read ${arg} as JSON (${err.message})`);
    }
  }
  const result = await checkAnswer({
    apiKey: process.env.ANTHROPIC_API_KEY,
    baseURL: process.env.ANTHROPIC_BASE_URL,
    question: input.question,
    answer: input.answer,
    sources: input.sources,
    language: input.language || "English",
  });
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  console.error(`answer-check: ${err.message}`);
  process.exitCode = 1;
}
