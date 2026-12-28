export interface TextSearchInputDto {
  query: string;
  knowledgeIds: string[];
  limit?: number;
  indexName: string;
}

export interface TextSearchOutputDto {
  indexName: string;
  query: string;
  count: number;
  chunks: {
    data: {
      knowledgeId: string;
      chunkId: string;
      chunkIndex: number;
      similarity: number;
      content: string;
      createdBy: string;
      updatedBy: string;
    }[];
  };
}
