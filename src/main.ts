import { config } from "./config/environment";
import {
  closeConnection,
  connectToDatabase,
} from "./services/connect.database";
import { generateCompletion, getTokenCount } from "./services/gen.azure";
import { vectorSearch } from "./services/search.database";
import {
  GenerateResponseInputDto,
  GenerateResponseOutputDto,
} from "./types/type.generate";
import { VectorSearchInputDto } from "./types/type.vector.search";

async function main() {
  try {
    await connectToDatabase();

    const vectorSearchInput: VectorSearchInputDto = {
      knowledgeIds: ["66dae44da8aef4d341454fc4"],
      query:
        "ถ้าจะไปส่งของที่ คลองนารายณ์ จังหวะจันทบุรี จะต้องเสียค่าส่งหรือป่าว และจะต้องใช้เวลากี่วัน โดยมียอดทั้งหมดอยู่ที่ 53294 บาท",
      topK: 3,
      indexName: "chunk-embedding-cosine-1536",
    };

    console.log("Performing vector search...");
    const searchResult = await vectorSearch(vectorSearchInput);

    const generateResponseInput: GenerateResponseInputDto = {
      chunks: searchResult.chunks,
      promptTemplate: `You are a helpful AI assistant. Answer the question based solely on the given context. Provide concise and direct answers without any unnecessary explanations or phrases.

Context:
{context}

Question: {question}

Answer the question in Thai language. If the information is not in the context, respond with "ขออภัย ไม่มีข้อมูลเพียงพอที่จะตอบคำถามนี้" and nothing else.`,
      query: searchResult.query,
    };

    console.log("Generating response...");
    const context = generateResponseInput.chunks.data
      .map((chunk) => chunk.content)
      .join("\n");

    const fullPrompt = generateResponseInput.promptTemplate
      .replace("{context}", context)
      .replace("{question}", generateResponseInput.query);

    const response = await generateCompletion(fullPrompt);

    const queryTokens = getTokenCount(generateResponseInput.query);
    const inputTokens = getTokenCount(context + response);
    const outputTokens = getTokenCount(response);

    const result: GenerateResponseOutputDto = {
      resultMessage: response,
      temperature: config.temperature,
      tokens: {
        queryTokens,
        inputTokens,
        outputTokens,
        usageTokens: inputTokens + outputTokens + queryTokens,
      },
    };

    const output = {
      resultMessage: result.resultMessage,
      tokens: result.tokens,
    };

    console.log("\nGenerated Response:");
    console.log(output);
  } catch (error) {
    console.error("An error occurred:", error);
  } finally {
    await closeConnection();
  }
}

main();
