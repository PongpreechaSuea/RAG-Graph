import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["user", "assistant"] },
    text: String,
    mode: String,
    sources: { relations: [String], chunks: [String] },
  },
  { _id: false }
);

export const Session =
  mongoose.models.Session ||
  mongoose.model(
    "Session",
    new mongoose.Schema(
      { title: String, messages: [messageSchema] },
      { timestamps: true }
    ),
    "chat_sessions"
  );
