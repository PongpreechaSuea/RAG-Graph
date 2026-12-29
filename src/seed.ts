import mongoose from "mongoose";
import { MONGODB_URI, collectionName } from "./config/environment";
import { closeConnection, connectToDatabase } from "./services/connect.database";
import { generateEmbeddings } from "./services/gen.openrouter";
import { knowledgeId, texts } from "./sample-data";
import { buildGraph } from "./services/graph.build";

const indexes = [
  {
    name: "chunk-embedding-cosine-1536",
    type: "vectorSearch",
    definition: {
      fields: [
        { type: "vector", path: "embedding", numDimensions: 1536, similarity: "cosine" },
        { type: "filter", path: "knowledgeId" },
        { type: "filter", path: "deleted" },
      ],
    },
  },
  {
    name: "chunk-full-text-search",
    definition: {
      mappings: {
        dynamic: true,
        fields: {
          content: { type: "string", analyzer: "lucene.thai" },
          keywords: { type: "string", analyzer: "lucene.thai" },
        },
      },
    },
  },
];

async function main() {
  // This replaces data, so it only ever runs against a database on this machine.
  if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)[:/]/.test(MONGODB_URI)) {
    throw new Error("seed only runs against a localhost MONGODB_URI");
  }
  await connectToDatabase();
  try {
    const collection = mongoose.connection.db!.collection(collectionName);
    const kid = new mongoose.Types.ObjectId(knowledgeId);

    console.log(`embedding ${texts.length} chunks...`);
    const docs = [];
    for (const [chunkIndex, content] of texts.entries()) {
      const embedding = await generateEmbeddings(content);
      docs.push({ knowledgeId: kid, chunkIndex, content, embedding, deleted: false, createdBy: kid, updatedBy: kid });
    }
    await collection.deleteMany({ knowledgeId: kid });
    await collection.insertMany(docs);

    const existing = (await collection.listSearchIndexes().toArray()).map((i) => i.name);
    for (const index of indexes) {
      if (!existing.includes(index.name)) await collection.createSearchIndex(index);
    }
    console.log("waiting for search indexes...");
    for (let tries = 0; ; tries++) {
      const all: any[] = await collection.listSearchIndexes().toArray();
      if (all.length >= indexes.length && all.every((i) => i.queryable)) break;
      if (tries > 60) throw new Error("search indexes are not ready after 2 minutes");
      await new Promise((r) => setTimeout(r, 2000));
    }

    const { chunks, failed } = await buildGraph([knowledgeId]);
    console.log(`done: ${chunks - failed}/${chunks} chunks in graph. knowledgeId = ${knowledgeId}`);
    if (failed) process.exitCode = 1;
  } finally {
    await closeConnection();
  }
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
