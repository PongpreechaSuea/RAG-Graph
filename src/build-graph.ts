import { closeConnection, connectToDatabase } from "./services/connect.database";
import { buildGraph } from "./services/search.graph";

async function main() {
  const knowledgeIds = process.argv.slice(2);
  if (!knowledgeIds.length) {
    throw new Error("usage: npm run build-graph -- <knowledgeId> [...]");
  }
  await connectToDatabase();
  try {
    const { chunks, failed } = await buildGraph(knowledgeIds);
    console.log(`done: ${chunks - failed}/${chunks} chunks`);
    if (failed) process.exitCode = 1;
  } finally {
    await closeConnection();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
