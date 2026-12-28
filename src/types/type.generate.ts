import { VectorSearchOutputDto } from "./type.vector.search";

export interface GenerateResponseInputDto {
  chunks: VectorSearchOutputDto["chunks"];
  promptTemplate: string;
  query: string;
}

export interface GenerateResponseOutputDto {
  resultMessage: string;
  temperature: number;
  tokens: {
    queryTokens: number;
    inputTokens: number;
    outputTokens: number;
    usageTokens: number;
  };
  // price: {
  //   unit: string;
  //   priceQuery: number;
  //   priceInput: number;
  //   priceOutput: number;
  //   priceUsage: number;
  // };
}
