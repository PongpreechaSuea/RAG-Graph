import express, { Request, Response } from "express";
import mongoose from "mongoose";
import { Chunk } from "../../models/chunk.model";
import { Session } from "../../models/session.model";
import { generateCompletion } from "../../services/gen.openrouter";
import { ask, modes } from "./api";

const router = express.Router();

const handle = (run: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response) => {
    try {
      await run(req, res);
    } catch (error) {
      console.error("Error in chat:", error);
      res.status(500).json({ error: "เกิดข้อผิดพลาด ดูรายละเอียดที่ log ของเซิร์ฟเวอร์" });
    }
  };

const findSession = async (id: string): Promise<any> =>
  mongoose.isValidObjectId(id) ? Session.findById(id).lean() : null;

// A follow-up such as "แล้วต้องทำยังไง" cannot be searched on its own, so it is rewritten first.
async function standalone(history: any[], question: string) {
  if (!history.length) return question;
  const talk = history
    .slice(-6)
    .map((m) => `${m.role}: ${m.text.slice(0, 600)}`)
    .join("\n");
  return generateCompletion(
    `Rewrite the last question so it can be understood without the conversation. Replace words like "it" or "มัน" with what they refer to, normally the main subject of the previous question, and do not change what is being asked. Keep its language. Do not answer it. Reply with the question only.\n\nConversation:\n${talk}\n\nLast question: ${question}`
  );
}

router.get("/", handle(async (_req, res) => {
  res.json(await Session.find().select("title updatedAt").sort({ updatedAt: -1 }).lean());
}));

router.post("/", handle(async (_req, res) => {
  res.status(201).json(await Session.create({ title: "แชตใหม่", messages: [] }));
}));

router.get("/:id", handle(async (req, res) => {
  const session = await findSession(req.params.id);
  if (!session) return res.status(404).json({ error: "ไม่พบ session" });
  res.json(session);
}));

router.post("/:id/messages", handle(async (req, res) => {
  const { query, mode } = req.body;
  if (typeof query !== "string" || !query.trim() || !modes.includes(mode)) {
    return res.status(400).json({ error: "ต้องมี query และ mode ที่รองรับ" });
  }
  const session = await findSession(req.params.id);
  if (!session) return res.status(404).json({ error: "ไม่พบ session" });

  const knowledgeIds = (await Chunk.distinct("knowledgeId")).map(String);
  const searched = await standalone(session.messages, query.trim());
  const { reply, relations, chunks } = await ask(mode, searched, knowledgeIds);

  const messages = [
    { role: "user", text: query.trim(), mode },
    { role: "assistant", text: reply, mode, sources: { relations, chunks } },
  ];
  await Session.updateOne(
    { _id: session._id },
    {
      $push: { messages: { $each: messages } },
      ...(session.messages.length ? {} : { $set: { title: query.trim().slice(0, 60) } }),
    }
  );
  res.json(messages[1]);
}));

export default router;
