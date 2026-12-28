import { BedrockChat } from "@langchain/community/chat_models/bedrock";

const tokens = {
    completionTokens: 0,
    promptTokens: 0,
    totalTokens: 0
}

const llm = new BedrockChat({
    model: "anthropic.claude-3-haiku-20240307-v1:0",
    region: "us-east-1",
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
    },
    callbacks: [
        {
            handleLLMEnd: async (llmResult) => {
                console.log(llmResult)
                if (llmResult.llmOutput?.usage) {
                    tokens.promptTokens = llmResult.llmOutput.usage.input_tokens;
                    tokens.completionTokens = llmResult.llmOutput.usage.output_tokens;
                    tokens.totalTokens = tokens.promptTokens + tokens.completionTokens;
                }
            },
        },
    ],
});

(async () => {
    try {
        const aiMsg = await llm.invoke([
            ["system", "Support only"],
            ["human", "แนะนำตัวหน่อย"],
        ]);
        console.log(aiMsg);
        // แสดง token usage หลังจากได้รับ response
        console.log('Token Usage:', {
            promptTokens: tokens.promptTokens,
            completionTokens: tokens.completionTokens,
            totalTokens: tokens.totalTokens
        });
    } catch (error) {
        console.error('Error:', error);
    }
})();