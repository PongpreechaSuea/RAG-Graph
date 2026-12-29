import mongoose from "mongoose";
import { collectionName } from "../config/environment";

const ObjectId = mongoose.Schema.Types.ObjectId;

const model = (name: string, schema: mongoose.Schema, suffix: string) =>
  mongoose.models[name] ||
  mongoose.model(name, schema, `${collectionName}_${suffix}`);

// Graph nodes.
export const Entity = model(
  "Entity",
  new mongoose.Schema({
    knowledgeId: { type: ObjectId, index: true },
    name: String,
    type: { type: String },
    description: String,
    embedding: [Number],
    chunkIds: [ObjectId],
  }),
  "entities"
);

// Graph edges: one relationship found in one chunk.
export const Edge = model(
  "Edge",
  new mongoose.Schema({
    knowledgeId: { type: ObjectId, index: true },
    chunkId: ObjectId,
    source: String,
    relation: String,
    target: String,
  }),
  "graph"
);

// A cluster of closely connected entities and the LLM's summary of it.
export const Community = model(
  "Community",
  new mongoose.Schema({
    knowledgeId: { type: ObjectId, index: true },
    title: String,
    summary: String,
    entities: [String],
  }),
  "communities"
);
