import express, { Request, Response } from "express";
import { config } from "../../config/environment";
import { generateCompletion, getTokenCount } from "../../services/gen.azure";
import { fullTextSearch } from "../../services/search.fulltext";
import { hybridSearch } from "../../services/search.hybrid";
import { graphSearch } from "../../services/search.graph";
import { vectorSearch } from "../../services/search.database";
import { GenerateResponseOutputDto } from "../../types/type.generate";
import { TextSearchInputDto } from "../../types/type.text.search";
import {
  HybridSearchInputDto,
  VectorSearchInputDto,
} from "../../types/type.vector.search";

const router = express.Router();

const promptTemplate = `
You are a helpful AI assistant, identifying as female.
- Always answer the question based solely on the context.
- If the user doesn't specify the language, respond in Thai. If the user requests a specific language, answer in that language.
- Format your response in Markdown, ensuring the article text is written as regular Markdown content and only code snippets are enclosed in triple backticks.
- If you don't have the necessary context or don't know the correct answer, inform the user that you don't know and ask them to provide more information to help you answer their question. However, if there is context that is similar or related to the answer, you can adapt it to provide a response.

Current date and time: {currentDateTime}
Context:
{context}

Question: {question}
`;

const vectorInput = (body: any): VectorSearchInputDto => ({
  knowledgeIds: body.knowledgeIds,
  query: body.query,
  topK: body.topK || 3,
  indexName: body.indexName,
});

const textInput = (body: any): TextSearchInputDto => ({
  knowledgeIds: body.knowledgeIds,
  query: body.query,
  limit: body.topK || 3,
  indexName: body.indexName,
});

const hybridInput = (body: any): HybridSearchInputDto => ({
  ...vectorInput(body),
  weights: {
    textWeight: body.weights.textWeight,
    vectorWeight: body.weights.vectorWeight,
  },
  searchConfig: {
    rankScore: body.searchConfig.rankScore,
    multiplier: body.searchConfig.multiplier,
  },
});

function buildResult(
  query: string,
  context: string,
  response: string
): GenerateResponseOutputDto {
  const queryTokens = getTokenCount(query);
  const inputTokens = getTokenCount(context + response);
  const outputTokens = getTokenCount(response);

  return {
    resultMessage: response,
    temperature: config.temperature,
    tokens: {
      queryTokens,
      inputTokens,
      outputTokens,
      usageTokens: inputTokens + outputTokens + queryTokens,
    },
  };
}

async function answer(
  query: string,
  context: string
): Promise<GenerateResponseOutputDto> {
  const currentDateTime = new Date().toLocaleString("th-TH", {
    timeZone: "Asia/Bangkok",
  });
  const prompt = promptTemplate
    .replace("{currentDateTime}", currentDateTime)
    .replace("{context}", context)
    .replace("{question}", query);

  const response = await generateCompletion(prompt);
  return buildResult(query, context, response);
}

function answerFromChunks(result: {
  query: string;
  chunks: { data: { content: string }[] };
}): Promise<GenerateResponseOutputDto> {
  const context = result.chunks.data.map((chunk) => chunk.content).join("\n");
  return answer(result.query, context);
}

function post(
  path: string,
  action: "search" | "generate",
  run: (body: any) => Promise<unknown>
) {
  router.post(path, async (req: Request, res: Response) => {
    try {
      res.json(await run(req.body));
    } catch (error) {
      console.error(`Error in ${action}:`, error);
      const noun = action === "search" ? "search" : "generation";
      res.status(500).json({ error: `An error occurred during ${noun}` });
    }
  });
}

post("/search", "search", (body) => vectorSearch(vectorInput(body)));

post("/generate", "generate", async (body) => {
  if (!body.query) throw new Error("query is required");
  return answer(body.query, body.context ?? "");
});

post("/search-and-generate", "search", async (body) =>
  answerFromChunks(await vectorSearch(vectorInput(body)))
);

post("/full-search", "search", (body) => fullTextSearch(textInput(body)));

post("/full-search-generate", "search", async (body) =>
  answerFromChunks(await fullTextSearch(textInput(body)))
);

post("/hybrid-search", "search", (body) => hybridSearch(hybridInput(body)));

post("/hybrid-search-generate", "search", async (body) =>
  answerFromChunks(await hybridSearch(hybridInput(body)))
);

post("/graph-search", "search", (body) => graphSearch(vectorInput(body)));

post("/graph-search-generate", "search", async (body) => {
  const result = await graphSearch(vectorInput(body));
  const context = [
    ...result.relations,
    ...result.chunks.data.map((chunk) => chunk.content),
  ].join("\n");
  return answer(result.query, context);
});

export default router;
