import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

export const MONGODB_URI = process.env.MONGODB_URI!;
if (!MONGODB_URI) {
  throw new Error("MONGODB_URI is not defined in the environment variables");
}
export const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY!;
export const OPENROUTER_BASE_URL =
  process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1";

export const modelGenerative: string =
  process.env.MODEL_GENERATE ?? "openai/gpt-4o-mini";
export const modelEmbeddings: string =
  process.env.MODEL_EMBEDDING ?? "openai/text-embedding-3-small";
export const temperature = parseFloat(process.env.TEMPERATURE ?? "0.5");

export const config = {
  modelGenerative,
  modelEmbeddings,
  temperature,
};

export const collectionName = (process.env.COLLECTION_NAME ??
  "chunks") as string;
