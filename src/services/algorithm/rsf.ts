import mongoose, { PipelineStage } from 'mongoose';
import { ObjectId } from "mongodb";
import { generateEmbeddings } from "../gen.azure";
import { Chunk } from "../../models/chunk.model";
import { collectionName } from "../../config/environment";

// Types and Interfaces
interface SearchResult {
  _id: mongoose.Types.ObjectId;
  content: string;
  knowledgeId: mongoose.Types.ObjectId;
  chunkIndex: number;
  vectorScore: number;
  textScore: number;
}

interface HybridSearchInputDto {
  query: string;
  knowledgeIds: string[];
  indexName: string;
  topK?: number;
  weights?: {
    textWeight: number;
    vectorWeight: number;
  };
  searchConfig?: {
    rankScore?: number;
    multiplier?: number;
  }
}

interface HybridSearchOutputDto {
  query: string;
  count: number;
  chunks: {
    data: Array<{
      position: number;
      knowledgeId: string;
      chunkId: string;
      chunkIndex: number;
      rawTextScore: number;
      rawVectorScore: number;
      textScore: number;
      vectorScore: number;
      score: number;
      content: string;
      keywords?: string[];
    }>;
  };
}

// Utility Functions
function normalizeScore(score: number, minScore: number, maxScore: number): number {
  if (maxScore === minScore) return 1;
  return (score - minScore) / (maxScore - minScore);
}

// Main Search Function
export async function hybridSearch(
  input: HybridSearchInputDto
): Promise<HybridSearchOutputDto> {
  try {
    const weights = input.weights || {
      textWeight: 0.6,
      vectorWeight: 0.4,
    };

    const limit = Number(input.topK || 10);
    const limitSearch = Number(limit * 3);
    const chunksCollectionFTS = "chunk-full-text-search2";

    const knowledgeObjectIds = input.knowledgeIds.map(id => new ObjectId(id));
    const queryEmbedding = await generateEmbeddings(input.query);

    const pipeline: any = [
      {
          $vectorSearch: {
              "index": input.indexName,
              "path": "embedding",
              "queryVector": queryEmbedding,
              "exact": true,
              "limit": limitSearch,
              "filter": {
                  "knowledgeId": {
                      "$in": knowledgeObjectIds
                  }
              }
          }
      },
      {
          $set: {
              "vectorScore": { $meta: "vectorSearchScore" }
          }
      },
      {
        $match: {
            "vectorScore": { "$gt": 0.3 },
        }
    },
      {
          $project: {
              "_id": 1,
              "keywords": 1,
              "content": 1,
              "knowledgeId": 1,
              "chunkIndex": 1,
              "vectorScore": 1
          }
      },
      {
          $unionWith: {
              "coll": collectionName,
              "pipeline": [
                  {
                      $search: {
                          "index": chunksCollectionFTS,
                          "text": {
                              "query": input.query,
                              "path": ["keywords","content"]
                          }
                      }
                  },
                  {
                      $match: {
                          "knowledgeId": {
                              "$in": knowledgeObjectIds
                          },
                          "textScore": { "$gt": 0.3 },
                      }
                  },
                  {
                      $set: {
                          "textScore": { $meta: "searchScore" }
                      }
                  },
                  { $limit: limitSearch },
                  {
                      $project: {
                          "_id": 1,
                          "content": 1,
                          "keywords": 1,
                          "knowledgeId": 1,
                          "chunkIndex": 1,
                          "textScore": 1
                      }
                  }
              ]
          }
      },
      {
          $group: {
              "_id": "$_id",
              "content": { $first: "$content" },
              "keywords": { $first: "$keywords" },
              "knowledgeId": { $first: "$knowledgeId" },
              "chunkIndex": { $first: "$chunkIndex" },
              "vectorScore": { $max: { $ifNull: ["$vectorScore", 0] } },
              "textScore": { $max: { $ifNull: ["$textScore", 0] } }
          }
      },
      {
          $facet: {
              "results": [
                  { $sort: { vectorScore: -1 } },
              ],
              "stats": [
                  {
                      $group: {
                          "_id": null,
                          "maxVectorScore": { $max: "$vectorScore" },
                          "minVectorScore": { $min: "$vectorScore" },
                          "maxTextScore": { $max: "$textScore" },
                          "minTextScore": { $min: "$textScore" }
                      }
                  }
              ]
          }
      }
  ];

    const results = await Chunk.aggregate(pipeline);
    const stats = results[0].stats[0];

    const finalResults = results[0].results
      .map((result: any) => {
        let normalizedVectorScore;
        let normalizedTextScore;
        if (result.vectorScore == 0) {
          normalizedVectorScore = 0;
        } else {
          normalizedVectorScore = normalizeScore(
            result.vectorScore || 0,
            stats.minVectorScore,
            stats.maxVectorScore
          );
        }
        if (result.textScore == 0) {
          normalizedTextScore = 0;
        } else {
          normalizedTextScore = normalizeScore(
            result.textScore || 0,
            stats.minTextScore,
            stats.maxTextScore
          );
        }

        const hybridScore = (normalizedVectorScore * weights.vectorWeight) +
          (normalizedTextScore * weights.textWeight);

        return {
          ...result,
          rawVectorScore: result.vectorScore || 0,
          rawTextScore: result.textScore || 0,
          vectorScore: normalizedVectorScore,
          textScore: normalizedTextScore,
          hybridScore
        };
      })
      .sort((a: any, b: any) => b.hybridScore - a.hybridScore)
      .slice(0, limit)
      .map((result: any, index: any) => ({
        ...result,
        position: index + 1
      }));



    return {
      query: input.query,
      count: finalResults.length,
      chunks: {
        data: finalResults.map((chunk: any, index: any) => ({
          position: index + 1,
          knowledgeId: chunk.knowledgeId.toString(),
          chunkId: chunk._id.toString(),
          chunkIndex: chunk.chunkIndex,
          rawTextScore: chunk.rawTextScore,
          textScore: chunk.textScore,
          keywords: chunk.keywords,
          rawVectorScore: chunk.rawVectorScore,
          vectorScore: chunk.vectorScore,
          content: chunk.content,
          score: chunk.hybridScore,
        })),
      },
    };
  } catch (error) {
    console.error("Hybrid search failed:", error);
    throw error;
  }
}