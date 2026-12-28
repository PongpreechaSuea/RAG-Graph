import mongoose from "mongoose";
import { collectionName } from "../config/environment";

const chunkSchema = new mongoose.Schema({
  knowledgeId: mongoose.Schema.Types.ObjectId,
  exact: Boolean,
  chunkIndex: Number,
  content: String,
  embedding: [Number],
  createdBy: mongoose.Schema.Types.ObjectId,
  updatedBy: mongoose.Schema.Types.ObjectId,
});

export const Chunk = mongoose.models.Chunk || mongoose.model("Chunk", chunkSchema, collectionName);