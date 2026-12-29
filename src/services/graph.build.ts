import Graph from "graphology";
import louvain from "graphology-communities-louvain";
import { ObjectId } from "mongodb";
import { Chunk } from "../models/chunk.model";
import { Community, Edge, Entity } from "../models/graph.model";
import { generateCompletion, generateEmbeddings } from "./gen.openrouter";

const extractPrompt = `Extract a knowledge graph from the text.
Reply with only JSON:
{"entities":[{"name":"","type":"","description":""}],"relations":[{"source":"","relation":"","target":""}]}
- Entities are things the text talks about: conditions, symptoms, treatments, foods, medicines, activities, people, organisations, amounts.
- description: one sentence saying what this text states about the entity.
- Cover every sentence: causes, risks, treatments, limits, schedules and warning signs are all relations. Split lists into one item each.
- source and target must be names listed in entities.
- Write in the text's language. If a known name below means the same thing, use it exactly.`;

export function parseJson(reply: string): any {
  const start = reply.indexOf("{");
  if (start < 0) throw new Error("no JSON object in reply");
  // The model sometimes adds a stray "}", so try each closing brace from the last one back.
  let failure: unknown = new Error("no JSON object in reply");
  for (let end = reply.lastIndexOf("}"); end > start; end = reply.lastIndexOf("}", end - 1)) {
    try {
      return JSON.parse(reply.slice(start, end + 1));
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

const clean = (v: unknown) =>
  typeof v === "string" ? v.trim().replace(/\s+/g, " ").toLowerCase() : "";

export async function retry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch {
    return run();
  }
}

type Node = { type: string; descriptions: Set<string>; chunkIds: Set<ObjectId> };

// Builds everything in memory first, so a failed run leaves the previous graph as it was.
async function buildOne(knowledgeId: ObjectId) {
  const chunks: any[] = await Chunk.find({
    knowledgeId: { $in: [knowledgeId] },
    deleted: { $ne: true },
  })
    .select("content")
    .lean();

  const nodes = new Map<string, Node>();
  const edges: any[] = [];
  let failed = 0;
  // shortcut: one call per chunk, in order, passing the last 300 names; batch and use embedding-based merging for a large corpus.
  for (const [i, chunk] of chunks.entries()) {
    try {
      const known = [...nodes.keys()].slice(-300).join(", ");
      const data = await retry(async () =>
        parseJson(
          await generateCompletion(
            `${extractPrompt}\n\nKnown names: ${known}\n\nText:\n${chunk.content}`
          )
        )
      );
      const node = (name: string) => {
        if (!nodes.has(name))
          nodes.set(name, { type: "", descriptions: new Set(), chunkIds: new Set() });
        const found = nodes.get(name)!;
        found.chunkIds.add(chunk._id);
        return found;
      };
      for (const e of data.entities ?? []) {
        const name = clean(e?.name);
        if (!name) continue;
        const found = node(name);
        found.type ||= clean(e.type);
        if (clean(e.description)) found.descriptions.add(e.description.trim());
      }
      for (const r of data.relations ?? []) {
        const [source, relation, target] = [r?.source, r?.relation, r?.target].map(clean);
        if (!source || !relation || !target) continue;
        node(source);
        node(target);
        edges.push({ knowledgeId, chunkId: chunk._id, source, relation, target });
      }
      console.log(`extracted ${i + 1}/${chunks.length}`);
    } catch (error) {
      failed++;
      console.error(`chunk ${chunk._id} failed:`, error);
    }
  }
  if (failed) return { chunks: chunks.length, failed };

  const entities = [];
  for (const [name, n] of nodes) {
    const description = [...n.descriptions].join(" ").slice(0, 1000);
    entities.push({
      knowledgeId,
      name,
      type: n.type,
      description,
      chunkIds: [...n.chunkIds],
      embedding: await generateEmbeddings(`${name}: ${description}`),
    });
  }

  const graph = new Graph({ type: "undirected" });
  for (const name of nodes.keys()) graph.addNode(name);
  for (const e of edges) {
    if (e.source !== e.target)
      graph.updateEdge(e.source, e.target, (a: any) => ({ weight: (a.weight ?? 0) + 1 }));
  }
  const groups = new Map<number, string[]>();
  for (const [name, group] of Object.entries(louvain(graph))) {
    groups.set(group, [...(groups.get(group) ?? []), name]);
  }

  // shortcut: one level of communities; Microsoft GraphRAG nests them (Leiden).
  const communities = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const inside = new Set(members);
    const facts = [
      ...members.map((m) => `${m}: ${[...nodes.get(m)!.descriptions].join(" ")}`),
      ...edges
        .filter((e) => inside.has(e.source) && inside.has(e.target))
        .map((e) => `${e.source} - ${e.relation} - ${e.target}`),
    ].join("\n");
    const report = await retry(async () =>
      parseJson(
        await generateCompletion(
          `Summarise this group of related facts. Use only these facts. Write the title and summary in the language of the facts (Thai facts must give a Thai title and summary).\nReply with only JSON: {"title":"","summary":""}\nThe summary is 3 to 6 sentences.\n\n${facts}`
        )
      )
    );
    communities.push({ knowledgeId, title: report.title, summary: report.summary, entities: members });
    console.log(`community ${communities.length}: ${report.title}`);
  }

  for (const [store, docs] of [
    [Entity, entities],
    [Edge, edges],
    [Community, communities],
  ] as const) {
    await store.deleteMany({ knowledgeId });
    await store.insertMany(docs);
  }
  console.log(
    `${entities.length} entities, ${edges.length} relations, ${communities.length} communities`
  );
  return { chunks: chunks.length, failed };
}

// Each knowledge set gets its own graph, so a query never sees another set's facts.
export async function buildGraph(knowledgeIds: string[]) {
  const total = { chunks: 0, failed: 0 };
  for (const id of knowledgeIds) {
    const { chunks, failed } = await buildOne(new ObjectId(id));
    total.chunks += chunks;
    total.failed += failed;
  }
  return total;
}
