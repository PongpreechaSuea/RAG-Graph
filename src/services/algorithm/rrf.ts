import { ObjectId } from "mongodb";
import { generateEmbeddings } from "../gen.azure";
import { Chunk } from "../../models/chunk.model";
import { collectionName } from "../../config/environment";

interface VectorSearchOptions {
  queryVector: number[];
  path: string;
  index: string;
  limit: number;
  numCandidates: number;
  exact?: boolean;
  filter?: any;
}

type VectorSearchStage = {
  $vectorSearch: VectorSearchOptions;
};

type SearchStage = {
  $search: {
    index: string;
    text: {
      query: string;
      path: string;
    };
  };
};

type PipelineStage = VectorSearchStage | SearchStage | any;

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
  };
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
      textScore: number;
      vectorScore: number;
      score: number;
      content: string;
      keywords?: string[];
    }>;
  };
}

export async function hybridSearch(
  input: HybridSearchInputDto
): Promise<HybridSearchOutputDto> {
  try {
    const weights = input.weights || {
      textWeight: 0.6,
      vectorWeight: 0.4,
    };

    const config = input.searchConfig || {
      rankScore: 60,
      multiplier: 2,
    };

    const limit = input.topK || 10;
    const limitSearch = limit * ( config.multiplier || 2 );
    const chunksCollectionFTS = "chunk-full-text-search2";
    const rawTextScoreGT = 1.5
    const rawVectorScoreGT = 0.5

    const knowledgeObjectIds = input.knowledgeIds.map(id => new ObjectId(id));
    const queryEmbedding = await generateEmbeddings(input.query);

    const pipeline: PipelineStage[] = [
      {
        $vectorSearch: {
          index: input.indexName,
          path: "embedding",
          queryVector: queryEmbedding,
          exact: true,
          limit: limitSearch,
          filter: {
            knowledgeId: {
              $in: knowledgeObjectIds
            }
          }
        }
      },
      {
        $set: {
          rawVectorScore: { $meta: "vectorSearchScore" }
        }
      },
      {
        $match: {
          rawVectorScore: { $gt: rawVectorScoreGT }
        }
      },
      {
        $group: {
          "_id": null,
          "docs": { $push: "$$ROOT" }
        }
      },
      {
        $unwind: {
          "path": "$docs",
          "includeArrayIndex": "rank"
        }
      },
      {                            
          $addFields: {
              "vs_score": {
                  $multiply: [
                    weights.vectorWeight,
                      {
                          $divide: [
                            config.rankScore,
                            { $add: ["$rank", config.rankScore] }
                          ]
                      }
                  ]
              }
          }
      },
      {
        $project: {
          "_id": "$docs._id",
          "knowledgeId": "$docs.knowledgeId",
          "chunkIndex": "$docs.chunkIndex",
          "keywords": "$docs.keywords",
          "content": "$docs.content",
          "rawVectorScore": "$docs.rawVectorScore",
          "vs_score": 1,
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
                  "path": [ "keywords"]
                }
              }
            },
            {
              $set: {
                rawTextScore: { $meta: "searchScore" }
              }
            },
            {
              $match: {
                "rawTextScore": { $gt: rawTextScoreGT }
              }
            },
            {
              $match: {
                "knowledgeId": {
                  "$in": knowledgeObjectIds
                }
              }
            },
            { $limit: limitSearch },
            {
              $group: {
                "_id": null,
                "docs": { $push: "$$ROOT" }
              }
            },
            {
              $unwind: {
                "path": "$docs",
                "includeArrayIndex": "rank"
              }
            },
            {                            
              $addFields: {
                  "fts_score": {
                      $multiply: [
                        weights.textWeight,
                          {
                              $divide: [
                                config.rankScore,
                                { $add: ["$rank", config.rankScore] }
                              ]
                          }
                      ]
                  }
              }
            },
            {
              $sort: {
                "fts_score": -1
              }
            },
            {
              $project: {
                "_id": "$docs._id",
                "knowledgeId": "$docs.knowledgeId",
                "chunkIndex": "$docs.chunkIndex",
                "keywords": "$docs.keywords",
                "content": "$docs.content",
                "rawTextScore": "$docs.rawTextScore",
                "fts_score": 1,
              }
            }
          ]
        }
      },
      {
        $group: {
          "_id": "$_id",
          "doc": { $first: "$$ROOT" },
          "vs_score": { $max: "$vs_score" },
          "fts_score": { $max: "$fts_score" },
          "rawVectorScore": { $max: "$rawVectorScore" },
          "rawTextScore": { $max: "$rawTextScore" }
        }
      },
      {
        $project: {
          "_id": 1,
          "knowledgeId": "$doc.knowledgeId",
          "chunkIndex": "$doc.chunkIndex",
          "keywords": "$doc.keywords",
          "content": "$doc.content",
          "rawTextScore": { $ifNull: ["$rawTextScore", 0] },
          "rawVectorScore": { $ifNull: ["$rawVectorScore", 0] },
          "textScore": { $ifNull: ["$fts_score", 0] },
          "vectorScore": { $ifNull: ["$vs_score", 0] },
          "score": {
            $add: [
              { $ifNull: ["$vs_score", 0] },
              { $ifNull: ["$fts_score", 0] }
            ]
          }
        }
      },
      { $sort: { score: -1 } },
      { $limit: limit }
    ];

    const results = await Chunk.aggregate(pipeline);

    return {
      query: input.query,
      count: results.length,
      chunks: {
        data: results.map((chunk, index) => ({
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
          score: chunk.score,
        })),
      },
    };
  } catch (error) {
    console.error("Hybrid search failed:", error);
    throw error;
  }
}