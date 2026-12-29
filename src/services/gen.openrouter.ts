import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import * as tiktoken from "tiktoken";
import {
  OPENROUTER_API_KEY,
  OPENROUTER_BASE_URL,
  config,
} from "../config/environment";

if (!OPENROUTER_API_KEY) {
  throw new Error("OPENROUTER_API_KEY is not defined in the environment variables");
}

const embeddings = new OpenAIEmbeddings({
  apiKey: OPENROUTER_API_KEY,
  model: config.modelEmbeddings,
  configuration: { baseURL: OPENROUTER_BASE_URL },
});

const llm = new ChatOpenAI({
  apiKey: OPENROUTER_API_KEY,
  model: config.modelGenerative,
  temperature: config.temperature,
  configuration: { baseURL: OPENROUTER_BASE_URL },
});

export async function generateEmbeddings(text: string): Promise<number[]> {
  return await embeddings.embedQuery(text);
}

// The prompt goes to the model as is: a PromptTemplate would read {braces} in documents as variables.
export async function generateCompletion(prompt: string): Promise<string> {
  const result = await llm.invoke(prompt);
  return result.content as string;
}

// An estimate: OpenRouter models do not all share this tokenizer.
const encoding = tiktoken.get_encoding("cl100k_base");

export function getTokenCount(text: string): number {
  return encoding.encode(text).length;
}
