import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createKimiGateway, classifyAiError, AiMisconfigured, listModels } from "../ai/ai-client";

/**
 * 文本模型提供方适配：
 * 1. 显式配置 AI_API_KEY + AI_BASE_URL + AI_TEXT_MODEL（OpenAI 兼容）优先；
 * 2. 否则使用平台注入的 Kimi 网关（KIMI_AGENTGW_*），模型取 listModels() 的 defaultModelId；
 * 3. 都没有 → AiMisconfigured（调用方映射为 503 AI_PROVIDER_UNAVAILABLE）。
 */
export interface TextProvider {
  name: string;
  getModel(): Promise<{ model: unknown; modelId: string }>;
}

export async function resolveTextProvider(): Promise<TextProvider> {
  const aiKey = process.env.AI_API_KEY;
  const aiBase = process.env.AI_BASE_URL;
  const aiModel = process.env.AI_TEXT_MODEL;
  if (aiKey && aiBase && aiModel) {
    const provider = createOpenAICompatible({
      name: "configured-openai-compatible",
      baseURL: aiBase,
      apiKey: aiKey,
    });
    return {
      name: "configured-openai-compatible",
      getModel: async () => ({ model: provider(aiModel), modelId: aiModel }),
    };
  }
  if (process.env.KIMI_AGENTGW_API_KEY && process.env.KIMI_AGENTGW_BASE_URL) {
    const provider = createKimiGateway();
    const { defaultModelId } = await listModels();
    return {
      name: "kimi-gw",
      getModel: async () => ({ model: provider(defaultModelId), modelId: defaultModelId }),
    };
  }
  throw new AiMisconfigured("AI_API_KEY/AI_BASE_URL/AI_TEXT_MODEL 未配置，平台网关也未供给");
}

export { classifyAiError, AiMisconfigured };
