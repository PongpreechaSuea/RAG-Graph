export interface VectorSearchOutputDto {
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

export interface VectorSearchInputDto {
  knowledgeIds: string[];
  query: string;
  topK?: number;
  indexName: string;
}

export interface HybridSearchInputDto {
  knowledgeIds: string[];
  query: string;
  topK?: number;
  indexName: string;
  weights: {
    textWeight: number,
    vectorWeight: number
  }
  searchConfig: {
    rankScore: number,
    multiplier: number
  }
}
