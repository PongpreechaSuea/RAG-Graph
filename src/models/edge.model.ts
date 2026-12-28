import mongoose from "mongoose";
import { collectionName } from "../config/environment";

// One relationship found in one chunk. Entities are the graph's nodes; chunkId links back to the text.
const edgeSchema = new mongoose.Schema({
  knowledgeId: mongoose.Schema.Types.ObjectId,
  chunkId: mongoose.Schema.Types.ObjectId,
  source: String,
  relation: String,
  target: String,
});
edgeSchema.index({ knowledgeId: 1, source: 1 });
edgeSchema.index({ knowledgeId: 1, target: 1 });
edgeSchema.index({ chunkId: 1 });

export const Edge =
  mongoose.models.Edge ||
  mongoose.model("Edge", edgeSchema, `${collectionName}_graph`);
