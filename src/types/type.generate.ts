export interface GenerateResponseOutputDto {
  resultMessage: string;
  temperature: number;
  tokens: {
    queryTokens: number;
    inputTokens: number;
    outputTokens: number;
    usageTokens: number;
  };
}
