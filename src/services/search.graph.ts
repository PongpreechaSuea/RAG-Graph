import { ObjectId } from "mongodb";
import { Chunk } from "../models/chunk.model";
import { Edge } from "../models/edge.model";
import { VectorSearchInputDto } from "../types/type.vector.search";
import { generateCompletion } from "./gen.azure";
import { vectorSearch } from "./search.database";

const extractPrompt = `Extract the factual relationships from the text below.
Reply with only a JSON array of objects: {"source": "...", "relation": "...", "target": "..."}
- source and target are short entity names (people, departments, documents, products, places, processes), written in the text's language.
- Use the same name every time for the same entity.
- Reply [] if there is no relationship.

Text:
`;

export function parseTriples(reply: string) {
  const start = reply.indexOf("[");
  const end = reply.lastIndexOf("]");
  if (start < 0 || end < start) throw new Error("no JSON array in reply");
  const items: any[] = JSON.parse(reply.slice(start, end + 1));
  const clean = (v: unknown) =>
    typeof v === "string" ? v.trim().replace(/\s+/g, " ").toLowerCase() : "";
  return items
    .map((t) => ({
      source: clean(t?.source),
      relation: clean(t?.relation),
      target: clean(t?.target),
    }))
    .filter((t) => t.source && t.relation && t.target);
}

// Safe to rerun: each chunk's edges are replaced, and edges of removed chunks are dropped.
export async function buildGraph(knowledgeIds: string[]) {
  const ids = knowledgeIds.map((id) => new ObjectId(id));
  const chunks: any[] = await Chunk.find({
    knowledgeId: { $in: ids },
    deleted: { $ne: true },
  })
    .select("content knowledgeId")
    .lean();

  await Edge.deleteMany({
    knowledgeId: { $in: ids },
    chunkId: { $nin: chunks.map((c) => c._id) },
  });

  let failed = 0;
  // shortcut: one LLM call at a time and every run redoes all chunks; batch or skip unchanged chunks when this gets slow or costly.
  for (const [i, chunk] of chunks.entries()) {
    try {
      const triples = parseTriples(
        await generateCompletion(extractPrompt + chunk.content)
      );
      await Edge.deleteMany({ chunkId: chunk._id });
      await Edge.insertMany(
        triples.map((t) => ({
          ...t,
          chunkId: chunk._id,
          knowledgeId: chunk.knowledgeId,
        }))
      );
      console.log(`${i + 1}/${chunks.length} ${chunk._id}: ${triples.length}`);
    } catch (error) {
      failed++;
      console.error(`${i + 1}/${chunks.length} ${chunk._id} failed:`, error);
    }
  }
  return { chunks: chunks.length, failed };
}

// Vector search picks the starting chunks, then one hop through shared entities adds related ones.
export async function graphSearch(input: VectorSearchInputDto) {
  const topK = Number(input.topK) || 3;
  const knowledgeIds = input.knowledgeIds.map((id) => new ObjectId(id));
  const seeds = await vectorSearch(input);
  const seedIds = seeds.chunks.data.map((c) => c.chunkId);

  const seedEdges: any[] = await Edge.find({
    knowledgeId: { $in: knowledgeIds },
    chunkId: { $in: seedIds.map((id) => new ObjectId(id)) },
  }).lean();
  const entities = [
    ...new Set(seedEdges.flatMap((e) => [e.source, e.target])),
  ];

  // shortcut: one hop, capped at 500 edges; a very common entity can crowd out others.
  const edges: any[] = entities.length
    ? await Edge.find({
        knowledgeId: { $in: knowledgeIds },
        $or: [{ source: { $in: entities } }, { target: { $in: entities } }],
      })
        .limit(500)
        .lean()
    : [];

  const links = new Map<string, number>();
  for (const e of edges) {
    const id = String(e.chunkId);
    if (!seedIds.includes(id)) links.set(id, (links.get(id) ?? 0) + 1);
  }
  const relatedIds = [...links]
    .sort((a, b) => b[1] - a[1])
    .slice(0, topK)
    .map(([id]) => id);

  const wanted = [...seedIds, ...relatedIds];
  const found: any[] = await Chunk.find({
    _id: { $in: wanted.map((id) => new ObjectId(id)) },
    knowledgeId: { $in: knowledgeIds },
    deleted: { $ne: true },
  }).lean();
  const byId = new Map(found.map((c) => [String(c._id), c]));
  const chunks = wanted.filter((id) => byId.has(id)).map((id) => byId.get(id));

  const relations = [
    ...new Set(
      [...seedEdges, ...edges]
        .filter((e) => byId.has(String(e.chunkId)))
        .map((e) => `${e.source} - ${e.relation} - ${e.target}`)
    ),
  ].slice(0, 50);

  return {
    indexName: input.indexName,
    query: input.query,
    count: chunks.length,
    relations,
    chunks: {
      data: chunks.map((c, i) => ({
        position: i + 1,
        chunkId: String(c._id),
        knowledgeId: String(c.knowledgeId),
        chunkIndex: c.chunkIndex as number,
        content: c.content as string,
        via: seedIds.includes(String(c._id)) ? "vector" : "graph",
      })),
    },
  };
}
