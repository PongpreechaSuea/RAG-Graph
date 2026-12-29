import { ObjectId } from "mongodb";
import { Chunk } from "../models/chunk.model";
import { Community, Edge, Entity } from "../models/graph.model";
import { VectorSearchInputDto } from "../types/type.vector.search";
import { parseJson, retry } from "./graph.build";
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

// "Nearest" is not the same as relevant: past the first few, drop anything far behind the best match.
const RELATIVE_CUTOFF = 0.7;
const ALWAYS_KEEP = 2;
const EXPANSION = 3; // chunks the graph may add on top of the direct matches

export function nearest<T>(items: T[], score: (item: T) => number, limit: number) {
  const ranked = items
    .map((item) => ({ item, score: score(item) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return ranked.filter(
    (r, i) => i < ALWAYS_KEEP || r.score >= ranked[0].score * RELATIVE_CUTOFF
  );
}

// Local search: the question is matched to both chunks and entities, then the graph adds what
// connects to them. Matching chunks directly covers what extraction left out of the graph.
export async function graphSearch(input: VectorSearchInputDto) {
  const topK = Number(input.topK) || 3;
  const knowledgeIds = input.knowledgeIds.map((id) => new ObjectId(id));
  const query = await generateEmbeddings(input.query);

  // shortcut: similarity is computed here over every entity and chunk; use vector indexes past a few thousand.
  const all: any[] = await Entity.find({ knowledgeId: { $in: knowledgeIds } }).lean();
  const live: any[] = await Chunk.find({
    knowledgeId: { $in: knowledgeIds },
    deleted: { $ne: true },
  }).lean();
  const byId = new Map(live.map((c) => [String(c._id), c]));
  const similarity = new Map(live.map((c) => [String(c._id), cosine(query, c.embedding)]));
  const score = (id: unknown) => similarity.get(String(id)) ?? 0;

  const direct = nearest(live, (c) => score(c._id), topK).map((r) => r.item);
  const seeds = nearest(all, (e) => cosine(query, e.embedding), Math.max(topK * 2, 5)).map((r) => r.item);

  // The graph adds the chunks that tie those matches together. A shared entity counts for less the
  // more chunks mention it: "diabetes" links to everything, so says little.
  const picked = new Map<string, { chunk: any; via: string }>(
    direct.map((c) => [String(c._id), { chunk: c, via: "vector" }])
  );
  const mentions = new Map<string, any[]>();
  for (const e of all) {
    for (const id of e.chunkIds) mentions.set(String(id), [...(mentions.get(String(id)) ?? []), e]);
  }
  const matchedNames = new Set(seeds.map((e) => e.name));
  const tie = (entities: any[]) => Math.max(0, ...entities.map((e) => 1 / e.chunkIds.length));
  const weight = (id: string) => {
    const own = mentions.get(id) ?? [];
    const names = new Set(own.map((e) => e.name));
    return direct.reduce(
      (sum, d) => sum + tie((mentions.get(String(d._id)) ?? []).filter((e) => names.has(e.name))),
      tie(own.filter((e) => matchedNames.has(e.name)))
    );
  };
  [...byId.keys()]
    .filter((id) => !picked.has(id))
    .map((id) => ({ id, weight: weight(id) }))
    .filter((c) => c.weight > 0)
    .sort((a, b) => b.weight - a.weight || score(b.id) - score(a.id))
    .slice(0, EXPANSION)
    .forEach((c) => picked.set(c.id, { chunk: byId.get(c.id), via: "graph" }));
  const chunks = [...picked.values()];

  // Relations are shown for the matched entities and for everything the chosen chunks mention.
  const matched = seeds.map((e) => e.name);
  const edges: any[] = await Edge.find({
    knowledgeId: { $in: knowledgeIds },
    $or: [
      { chunkId: { $in: chunks.map((p) => p.chunk._id) } },
      { source: { $in: matched } },
      { target: { $in: matched } },
    ],
  }).lean();
  const names = matched;

  const communities: any[] = await Community.find({
    knowledgeId: { $in: knowledgeIds },
    entities: { $in: names },
  }).lean();
  const overlap = (c: any) => c.entities.filter((n: string) => names.includes(n)).length;

  const fromChosen = (e: any) => Number(picked.has(String(e.chunkId)));

  return {
    indexName: input.indexName,
    query: input.query,
    count: chunks.length,
    entities: seeds
      .filter((e) => e.chunkIds.some((id: ObjectId) => byId.has(String(id))))
      .map((e) => ({ name: e.name as string, type: e.type as string, description: e.description as string })),
    relations: [
      ...new Set(
        edges
          .filter((e) => byId.has(String(e.chunkId)))
          .sort((a, b) => fromChosen(b) - fromChosen(a))
          .map((e) => `${e.source} - ${e.relation} - ${e.target}`)
      ),
    ].slice(0, 50),
    communities: communities
      .sort((a, b) => overlap(b) - overlap(a))
      .slice(0, 2)
      .map((c) => ({ title: c.title as string, summary: c.summary as string })),
    chunks: {
      data: chunks.map(({ chunk: c, via }, i) => ({
        position: i + 1,
        chunkId: String(c._id),
        knowledgeId: String(c.knowledgeId),
        chunkIndex: c.chunkIndex as number,
        content: c.content as string,
        via,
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
      return retry(async () => {
        const reply = await generateCompletion(
        `From these reports, list points that answer the question. Score each 1 to 100.\nA point must restate something a report says about the subject of the question. Never connect a report about something else to that subject. If no report mentions the subject, reply with an empty list.\nReply with exactly one JSON object for all reports: {"points":[{"point":"","score":0}]}\n\nQuestion: ${query}\n\n${text}`
      );
        return parseJson(reply).points ?? [];
      });
    })
  );
  return replies
    .flat()
    .filter((p: any) => p?.point && p.score > 0)
    .sort((a: any, b: any) => b.score - a.score)
    .slice(0, 30)
    .map((p: any) => p.point as string);
}
