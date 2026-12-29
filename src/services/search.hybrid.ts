import { ObjectId } from "mongodb";
import { generateEmbeddings } from "./gen.openrouter";
import { Chunk } from "../models/chunk.model";
import { collectionName } from "../config/environment";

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
    const chunksCollectionFTS = "chunk-full-text-search";
    const rawTextScoreGT = 0.00
    const rawVectorScoreGT = 0.00
    const hybridThreshold = 0.00

    const knowledgeObjectIds = input.knowledgeIds.map(id => new ObjectId(id));
    const queryEmbedding = await generateEmbeddings(input.query);

    const vectorSearchOptions = {
      queryVector: queryEmbedding,
      path: "embedding",
      index: input.indexName,
      limit: limitSearch,
      exact: true,
      filter: {
        knowledgeId: {
          $in: knowledgeObjectIds
        },
        deleted: { $ne: true }
      }
    };
  
    const textSearchOptions = {
      index: chunksCollectionFTS,
      text: {
        query: input.query,
        path: [ "content", "keywords" ]
      }
    };

    const pipeline : any = [
      { $vectorSearch: vectorSearchOptions },
      { $set: { rawVectorScore: { $meta: 'vectorSearchScore' } } },
      { $match: { rawVectorScore: { $gt: rawVectorScoreGT } } },
      { $group: { _id: null, docs: { $push: '$$ROOT' } } },
      { $unwind: { path: '$docs', includeArrayIndex: 'rank' } },
      {
        $addFields: {
          vs_score: {
            $multiply: [
              Number(weights.vectorWeight),
              {
                $divide: [1.0, { $add: ['$rank', Number(config.rankScore)] }]
              }
            ]
          }
        }
      },
      {
        $project: {
          _id: '$docs._id',
          knowledgeId: '$docs.knowledgeId',
          chunkIndex: '$docs.chunkIndex',
          keywords: '$docs.keywords',
          content: '$docs.content',
          rawVectorScore: '$docs.rawVectorScore',
          vs_score: 1
        }
      },
      {
        $unionWith: {
          coll: collectionName,
          pipeline: [
            { $search: textSearchOptions },
            {
              $match: {
                knowledgeId: { $in: knowledgeObjectIds },
                deleted: { $ne: true }
              }
            },
            { $set: { rawTextScore: { $meta: 'searchScore' } } },
            {
              $addFields: {
                sigmoidScore: {
                  $multiply: [1, { $divide: [1, { $sum: [1, { $exp: { $multiply: [-1, '$rawTextScore'] } }] }] }]
                }
              }
            },
            { $match: { sigmoidScore: { $gt: rawTextScoreGT } } },
            { $limit: limitSearch },
            { $group: { _id: null, docs: { $push: '$$ROOT' } } },
            { $unwind: { path: '$docs', includeArrayIndex: 'rank' } },
            {
              $addFields: {
                fts_score: {
                  $multiply: [
                    Number(weights.textWeight),
                    {
                      $divide: [1.0, { $add: ['$rank', Number(config.rankScore)] }]
                    }
                  ]
                }
              }
            },
            {
              $project: {
                _id: '$docs._id',
                knowledgeId: '$docs.knowledgeId',
                chunkIndex: '$docs.chunkIndex',
                keywords: '$docs.keywords',
                content: '$docs.content',
                rawTextScore: '$docs.rawTextScore',
                sigmoidScore: '$docs.sigmoidScore',
                fts_score: 1
              }
            }
          ]
        }
      },
      {
        $group: {
          _id: '$_id',
          doc: { $first: '$$ROOT' },
          vs_score: { $max: '$vs_score' },
          fts_score: { $max: '$fts_score' },
          rawVectorScore: { $max: '$rawVectorScore' },
          rawTextScore: { $max: '$rawTextScore' },
          sigmoidScore: { $max: '$sigmoidScore' }
        }
      },
      {
        $project: {
          _id: 1,
          knowledgeId: '$doc.knowledgeId',
          chunkIndex: '$doc.chunkIndex',
          content: '$doc.content',
          keywords: '$doc.keywords',
          sigmoidScore: '$sigmoidScore',
          rawTextScore: { $ifNull: ['$rawTextScore', 0] },
          rawVectorScore: { $ifNull: ['$rawVectorScore', 0] },
          textScore: { $ifNull: ['$fts_score', 0] },
          vectorScore: { $ifNull: ['$vs_score', 0] }
        }
      },
      {
        $addFields: {
          score: {
            $add: ['$textScore', '$vectorScore']
          }
        }
      },
      { $match: { score: { $gt: hybridThreshold } } },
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
          sigmoidScore: chunk.sigmoidScore,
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
