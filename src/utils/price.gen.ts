import { priceEmb, priceIn, priceOut } from "../config/environment";

export function calculatePrice(tokens: {
  queryTokens: number;
  inputTokens: number;
  outputTokens: number;
}): {
  unit: string;
  priceQuery: number;
  priceInput: number;
  priceOutput: number;
  priceUsage: number;
} {
  const priceQuery = (priceEmb as number) * (tokens.queryTokens / 1000);
  const priceInput = (priceIn as number) * (tokens.inputTokens / 1000);
  const priceOutput = (priceOut as number) * (tokens.outputTokens / 1000);
  const priceUsage = priceInput + priceOutput + priceQuery;

  return {
    unit: "USD",
    priceQuery,
    priceInput,
    priceOutput,
    priceUsage,
  };
}
