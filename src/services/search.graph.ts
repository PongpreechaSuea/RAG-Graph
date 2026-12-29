import { ObjectId } from "mongodb";
import { Chunk } from "../models/chunk.model";
import { Community, Edge, Entity } from "../models/graph.model";
import { VectorSearchInputDto } from "../types/type.vector.search";
import { parseJson } from "./graph.build";
import { generateCompletion, generateEmbeddings } from "./gen.openrouter";

function cosine(a: number[], b: number[]) {
  let dot = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return dot / Math.sqrt(x * y) || 0;
}

const best = <T extends { embedding: number[] }>(items: T[], query: number[], n: number) =>
  items
    .map((item) => ({ item, score: cosine(query, item.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((s) => s.item);

// Local search: the question is matched to entities, and everything else follows from the graph.
export async function graphSearch(input: VectorSearchInputDto) {
  const topK = Number(input.topK) || 3;
  const knowledgeIds = input.knowledgeIds.map((id) => new ObjectId(id));
  const query = await generateEmbeddings(input.query);

  // shortcut: similarity is computed here over every entity; use a vector index past a few thousand.
  const all: any[] = await Entity.find({ knowledgeId: { $in: knowledgeIds } }).lean();
  const seeds = best(all, query, Math.max(topK * 2, 5));
  const names = seeds.map((e) => e.name);

  const edges: any[] = await Edge.find({
    knowledgeId: { $in: knowledgeIds },
    $or: [{ source: { $in: names } }, { target: { $in: names } }],
  }).lean();

  const chunkIds = [...seeds.flatMap((e) => e.chunkIds), ...edges.map((e) => e.chunkId)];
  const live: any[] = await Chunk.find({
    _id: { $in: chunkIds },
    knowledgeId: { $in: knowledgeIds },
    deleted: { $ne: true },
  }).lean();
  const chunks = best(live, query, topK);
  const liveIds = new Set(live.map((c) => String(c._id)));

  const communities: any[] = await Community.find({
    knowledgeId: { $in: knowledgeIds },
    entities: { $in: names },
  }).lean();
  const overlap = (c: any) => c.entities.filter((n: string) => names.includes(n)).length;

  return {
    indexName: input.indexName,
    query: input.query,
    count: chunks.length,
    entities: seeds
      .filter((e) => e.chunkIds.some((id: ObjectId) => liveIds.has(String(id))))
      .map((e) => ({ name: e.name as string, type: e.type as string, description: e.description as string })),
    relations: [
      ...new Set(
        edges
          .filter((e) => liveIds.has(String(e.chunkId)))
          .map((e) => `${e.source} - ${e.relation} - ${e.target}`)
      ),
    ].slice(0, 50),
    communities: communities
      .sort((a, b) => overlap(b) - overlap(a))
      .slice(0, 2)
      .map((c) => ({ title: c.title as string, summary: c.summary as string })),
    chunks: {
      data: chunks.map((c: any, i) => ({
        position: i + 1,
        chunkId: String(c._id),
        knowledgeId: String(c.knowledgeId),
        chunkIndex: c.chunkIndex as number,
        content: c.content as string,
        via: "graph",
      })),
    },
  };
}

// Global search: every community report is checked for points that answer the question.
export async function globalPoints(knowledgeIds: string[], query: string) {
  const reports: any[] = await Community.find({
    knowledgeId: { $in: knowledgeIds.map((id) => new ObjectId(id)) },
  }).lean();
  const batches = [];
  for (let i = 0; i < reports.length; i += 8) batches.push(reports.slice(i, i + 8));

  // shortcut: all batches run at once and each question costs one call per 8 communities.
  const replies = await Promise.all(
    batches.map(async (batch) => {
      const text = batch.map((r) => `## ${r.title}\n${r.summary}`).join("\n\n");
      const reply = await generateCompletion(
        `From these reports, list points that help answer the question. Score each 1 to 100. Use only the reports.\nReply with only JSON: {"points":[{"point":"","score":0}]}\n\nQuestion: ${query}\n\n${text}`
      );
      return parseJson(reply).points ?? [];
    })
  );
  return replies
    .flat()
    .filter((p: any) => p?.point && p.score > 0)
    .sort((a: any, b: any) => b.score - a.score)
    .slice(0, 30)
    .map((p: any) => p.point as string);
}
