import { AzureChatOpenAI, AzureOpenAIEmbeddings } from "@langchain/openai";
import * as tiktoken from "tiktoken";
import {
  AZURE_OPENAI_API_KEY,
  AZURE_OPENAI_API_VERSION,
  AZURE_OPENAI_ENDPOINT,
  config,
  deploymentMap,
} from "../config/environment";

const embeddings = new AzureOpenAIEmbeddings({
  azureOpenAIApiKey: AZURE_OPENAI_API_KEY,
  azureOpenAIApiInstanceName: new URL(AZURE_OPENAI_ENDPOINT).hostname.split(
    "."
  )[0],
  azureOpenAIApiDeploymentName: deploymentMap[config.modelEmbeddings].modelName,
  azureOpenAIApiVersion: AZURE_OPENAI_API_VERSION,
});

const llm = new AzureChatOpenAI({
  azureOpenAIApiKey: AZURE_OPENAI_API_KEY,
  azureOpenAIApiInstanceName: new URL(AZURE_OPENAI_ENDPOINT).hostname.split(
    "."
  )[0],
  azureOpenAIApiDeploymentName: config.modelGenerative,
  azureOpenAIApiVersion: AZURE_OPENAI_API_VERSION,
  temperature: config.temperature,
});

export async function generateEmbeddings(text: string): Promise<number[]> {
  return await embeddings.embedQuery(text);
}

// The prompt goes to the model as is: a PromptTemplate would read {braces} in documents as variables.
export async function generateCompletion(prompt: string): Promise<string> {
  const result = await llm.invoke(prompt);
  return result.content as string;
}

export function getTokenCount(text: string): number {
  const encoding = tiktoken.encoding_for_model(config.modelGenerative as any);
  return encoding.encode(text).length;
}
