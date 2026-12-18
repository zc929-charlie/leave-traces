import { Hono } from "hono";
import { z } from "zod";
import { eq, desc } from "drizzle-orm";
import { generateText } from "ai";
import { getDb } from "../queries/connection";
import { conversations, messages, memories, goals } from "@db/schema";
import { requireAuth, authUser } from "../lib/authn";
import { err } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { resolveTextProvider, classifyAiError, AiMisconfigured } from "../lib/ai-provider";
import { isoReq } from "../services/serialize";
import { rateLimit } from "../lib/ratelimit";

export const assistantRoutes = new Hono();
assistantRoutes.use("*", requireAuth);

async function loadContext(ownerId: string) {
  const db = getDb();
  const memRows = await db
    .select()
    .from(memories)
    .where(eq(memories.ownerId, ownerId))
    .orderBy(desc(memories.createdAt), desc(memories.id))
    .limit(5);
  const goalRows = await db
    .select()
    .from(goals)
    .where(eq(goals.ownerId, ownerId))
    .orderBy(desc(goals.createdAt), desc(goals.id))
    .limit(5);

  const parts: string[] = [];
  if (memRows.length) {
    parts.push(
      "用户近期记忆：" +
        memRows
          .map((m) => `- ${m.capturedAt.toISOString().slice(0, 10)} ${m.title}${m.note ? `（${m.note}）` : ""}${m.tag ? ` [${m.tag}]` : ""}`)
          .join("\n"),
    );
  }
  if (goalRows.length) {
    parts.push(
      "用户目标：" +
        goalRows.map((g) => `- ${g.title}（进度 ${g.progress}%${g.next ? `，下一步：${g.next}` : ""}）`).join("\n"),
    );
  }
  return { context: parts.join("\n\n"), memoryIds: memRows.map((m) => m.id) };
}

// POST /api/assistant/chat
assistantRoutes.post(
  "/chat",
  rateLimit({ key: "ai-chat", max: 60, windowMs: 10 * 60_000 }),
  async (c) => {
    const me = authUser(c);
    const body = await parseBody(
      c,
      z.object({
        message: z.string().min(1).max(4000),
        conversationId: z.string().min(1).nullable(),
      }),
    );
    const db = getDb();

    let convId = body.conversationId;
    if (convId) {
      const conv = await db.query.conversations.findFirst({ where: eq(conversations.id, convId) });
      if (!conv || conv.ownerId !== me.id) throw err.notFound();
    } else {
      convId = crypto.randomUUID();
      await db.insert(conversations).values({ id: convId, ownerId: me.id });
    }

    // 仅取当前用户自己的记忆与目标作为上下文
    const { context, memoryIds } = await loadContext(me.id);
    const history = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, convId))
      .orderBy(desc(messages.createdAt))
      .limit(10);
    const historyAsc = history.reverse().map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    let providerName: string;
    let modelId: string;
    let answer: string;
    try {
      const provider = await resolveTextProvider();
      const { model, modelId: mid } = await provider.getModel();
      providerName = provider.name;
      modelId = mid;
      const result = await generateText({
        model: model as never,
        system:
          "你是「留迹」——一个校园成长档案应用——内置的伙伴型助手。基于用户自己的记忆与目标回答，语气温和、具体，不编造用户档案中没有的事实。" +
          (context ? `\n\n${context}` : "\n\n（该用户暂无记忆与目标记录。）"),
        messages: [...historyAsc, { role: "user", content: body.message }],
      });
      answer = result.text;
    } catch (e) {
      const classified = classifyAiError(e);
      if (classified instanceof AiMisconfigured) {
        throw err.unavailable("AI_PROVIDER_UNAVAILABLE", "文本模型未配置，暂时无法回答");
      }
      throw err.badGateway("AI_PROVIDER_ERROR", "模型供应商调用失败，请稍后再试");
    }

    const msgUserId = crypto.randomUUID();
    const msgAssistantId = crypto.randomUUID();
    await db.insert(messages).values({
      id: msgUserId,
      conversationId: convId,
      role: "user",
      content: body.message,
    });
    await db.insert(messages).values({
      id: msgAssistantId,
      conversationId: convId,
      role: "assistant",
      content: answer,
      contextMemoryIds: memoryIds,
      provider: providerName!,
      model: modelId!,
    });
    await db
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, convId));
    const saved = (await db.query.messages.findFirst({ where: eq(messages.id, msgAssistantId) }))!;

    return c.json({
      conversationId: convId,
      message: {
        id: saved.id,
        role: "assistant",
        content: saved.content,
        createdAt: isoReq(saved.createdAt),
      },
      provider: providerName!,
      model: modelId!,
      contextMemoryIds: memoryIds,
    });
  },
);

// GET /api/assistant/conversations/{id}（owner）
assistantRoutes.get("/conversations/:id", async (c) => {
  const me = authUser(c);
  const db = getDb();
  const conv = await db.query.conversations.findFirst({
    where: eq(conversations.id, c.req.param("id")),
  });
  if (!conv || conv.ownerId !== me.id) throw err.notFound();
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conv.id))
    .orderBy(messages.createdAt);
  return c.json({
    id: conv.id,
    messages: rows.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: isoReq(m.createdAt),
    })),
  });
});
