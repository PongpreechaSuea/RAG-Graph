import express, { Request, Response } from "express";
import { config } from "../../config/environment";
import { generateCompletion, getTokenCount } from "../../services/gen.openrouter";
import { fullTextSearch } from "../../services/search.fulltext";
import { hybridSearch } from "../../services/search.hybrid";
import { globalPoints, graphSearch } from "../../services/search.graph";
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
- Use only facts stated in the context. Never add advice, causes, symptoms or numbers from your own knowledge.
- You may link several facts from the context into a chain, but do not claim a cause and effect the context does not state.
- Treat everyday and formal words for the same thing as the same, such as "เหล้า" and "แอลกอฮอล์".
- First find the facts about what the user asked. A fact that answers even part of the question is an answer: state it directly, without saying that information is missing.
- Only when there is no such fact, reply "ข้อมูลที่มีไม่ได้กล่าวถึงเรื่องนี้" (translated if another language was asked for) and nothing else, except that for a health problem you also suggest seeing a doctor. A shared word such as "ปวด" does not make a fact relevant.
- Respond in Thai unless the user asks for another language. Format in Markdown.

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

post("/graph-search", "search", (body) =>
  graphSearch({ ...vectorInput(body), topK: body.topK || 5 })
);

const vectorIndex = "chunk-embedding-cosine-1536";

export const modes = ["local", "global", "vector"] as const;

// Search in the chosen mode, answer, and report what the answer was built from.
export async function ask(
  mode: (typeof modes)[number],
  query: string,
  knowledgeIds: string[],
  topK = 5
) {
  let context: string[] = [];
  let relations: string[] = [];
  let chunks: string[] = [];
  const input = { knowledgeIds, query, topK, indexName: vectorIndex };

  if (mode === "global") {
    context = await globalPoints(knowledgeIds, query);
  } else if (mode === "local") {
    const found = await graphSearch(input);
    relations = found.relations;
    chunks = found.chunks.data.map((chunk) => chunk.content);
    context = [
      ...found.communities.map((c) => `${c.title}: ${c.summary}`),
      ...found.entities.map((e) => `${e.name}: ${e.description}`),
      ...relations,
      ...chunks,
    ];
  } else {
    chunks = (await vectorSearch(input)).chunks.data.map((chunk) => chunk.content);
    context = chunks;
  }

  const result = await answer(query, context.join("\n"));
  return { result, reply: result.resultMessage, relations, chunks };
}

post("/graph-search-generate", "search", async (body) => {
  if (!body.query) throw new Error("query is required");
  return (await ask("local", body.query, body.knowledgeIds, Number(body.topK) || 5)).result;
});

post("/graph-global-generate", "search", async (body) => {
  if (!body.query) throw new Error("query is required");
  return (await ask("global", body.query, body.knowledgeIds)).result;
});

export default router;
