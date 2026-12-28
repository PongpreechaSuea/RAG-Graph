import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

export const MONGODB_URI = process.env.MONGODB_URI!;
if (!MONGODB_URI) {
  throw new Error("MONGODB_URI is not defined in the environment variables");
}
export const AZURE_OPENAI_API_KEY = process.env.AZURE_OPENAI_API_KEY!;
export const AZURE_OPENAI_ENDPOINT = process.env.AZURE_OPENAI_ENDPOINT!;
export const AZURE_OPENAI_API_VERSION = process.env.AZURE_OPENAI_API_VERSION!;

type ModelEmbeddingTypes = "text-embedding-3-small" | "gpt-4o" | "gpt-4o-mini";

export const modelGenerative: string =
  process.env.MODEL_GENERATE ?? "gpt-4o-mini";
export const modelEmbeddings: ModelEmbeddingTypes =
  (process.env.MODEL_EMBEDDING as ModelEmbeddingTypes) ||
  "text-embedding-3-small";
export const temperature = parseFloat(process.env.TEMPERATURE ?? "0.5");

export const config = {
  modelGenerative,
  modelEmbeddings,
  temperature,
};

export const collectionName = (process.env.COLLECTION_NAME ??
  "chunks") as string;

export const deploymentMap = {
  "gpt-4o": {
    modelName: "gpt-4o",
    modelVersion: "2024-05-13",
  },
  "gpt-4o-mini": {
    modelName: "gpt-4o-mini",
    modelVersion: "2024-07-18",
  },
  "text-embedding-3-small": {
    modelName: "text-embedding-3-small",
    modelVersion: "1",
  },
};

export const priceModel = {
  Ada: 0.0001,
  "text-embedding-3-large": 0.00013,
  "text-embedding-3-small": 0.00002,
  "gpt-4o-mini-input": 0.00015,
  "gpt-4o-mini-output": 0.0006,
};

function getPriceModelValue(key: string): number | undefined {
  return priceModel[key as keyof typeof priceModel];
}
export const priceIn = getPriceModelValue(`${modelGenerative}-input`);
export const priceOut = getPriceModelValue(`${modelGenerative}-output`);
export const priceEmb = getPriceModelValue(`${modelEmbeddings}`);
