import { ObjectId } from "mongodb";
import { VectorSearchInputDto, VectorSearchOutputDto } from "../types/type.vector.search";
import { generateEmbeddings } from "./gen.openrouter";
import { Chunk } from "../models/chunk.model";

export async function vectorSearch(
  input: VectorSearchInputDto
): Promise<VectorSearchOutputDto> {
  const queryEmbedding = await generateEmbeddings(input.query);

  const vectorSearchOptions: any = {
    queryVector: queryEmbedding,
    path: "embedding",
    index: input.indexName,
    limit: input.topK || 3,
    exact: true,
    filter: {
      knowledgeId: {
        $in: input.knowledgeIds.map((id) => new ObjectId(id)),
      },
    },
  };

  const pipeline = [
    {
      $vectorSearch: vectorSearchOptions,
    },
    { $set: { score: { $meta: 'vectorSearchScore' } } },
    { $match: { score: { $gt: 0.6 } } },
    { $sort: { score: -1 } },
    {
      $project: {
        _id: 1,
        knowledgeId: 1,
        title: 1,
        category: 1,
        keywords: 1,
        content: 1,
        chunkIndex: 1,
        createdBy: 1,
        updatedBy: 1,
        score: 1
      },
    },
  ];

  const results = await Chunk.aggregate(pipeline as any);

  return {
    indexName: input.indexName,
    query: input.query,
    count: results.length,
    chunks: {
      data: results.map((chunk, index) => ({
        position: index + 1,
        knowledgeId: chunk.knowledgeId.toHexString(),
        chunkId: chunk._id.toHexString(),
        chunkIndex: chunk.chunkIndex,
        keywords: chunk.keywords,
        similarity: chunk.score,
        content: chunk.content,
        createdBy: chunk.createdBy.toHexString(),
        updatedBy: chunk.updatedBy.toHexString(),
      })),
    },
  };
}
