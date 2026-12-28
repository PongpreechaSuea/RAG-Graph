import { ObjectId } from "mongodb";
import { Chunk } from "../models/chunk.model";
import { TextSearchInputDto } from "../types/type.text.search";

export const fullTextSearch = async (input: TextSearchInputDto) => {
  const KnowledgeIdsObjectId = input.knowledgeIds.map((id: string) => new ObjectId(id));
  const textSearchOptions = {
    index: input.indexName,
    text: {
      query: input.query,
      path: [ "content", "keywords" ]
    }
  };

  const pipeline : any = [
    { $search: textSearchOptions },
    { $match: { knowledgeId: { $in: KnowledgeIdsObjectId }, deleted: { $ne: true } } },
    { $set: { score: { $meta: 'searchScore' } } },
    {
      $addFields: {
        sigmoidScore: {
          $multiply: [1, { $divide: [1, { $sum: [1, { $exp: { $multiply: [-1, '$score'] } }] }] }]
        }
      }
    },
    { $match: { sigmoidScore: { $gt: 0.0 } } },
    { $limit: Number(input.limit) || 10 },
    {
      $project: {
        _id: 1,
        knowledgeId: 1,
        keywords: 1,
        content: 1,
        chunkIndex: 1,
        createdBy: 1,
        updatedBy: 1,
        score: 1,
        sigmoidScore: 1
      }
    }
  ];
  const results = await Chunk.aggregate(pipeline);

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
          textScore: chunk.score,
          similarity: chunk.sigmoidScore,
          content: chunk.content,
          createdBy: chunk.createdBy.toHexString(),
          updatedBy: chunk.updatedBy.toHexString(),
        })),
      },
    };
};
