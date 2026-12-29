import { writeFileSync } from "fs";
import { Community, Edge, Entity } from "./models/graph.model";
import { closeConnection, connectToDatabase } from "./services/connect.database";

// Writes graph.html: every entity and relation, coloured by community.
async function main() {
  await connectToDatabase();
  try {
    const entities: any[] = await Entity.find().select("-embedding").lean();
    const edges: any[] = await Edge.find().lean();
    const communities: any[] = await Community.find().lean();

    const id = (knowledgeId: unknown, name: string) => `${knowledgeId}:${name}`;
    const group = new Map<string, string>();
    for (const c of communities) {
      for (const name of c.entities) group.set(id(c.knowledgeId, name), c.title);
    }
    const nodes = entities.map((e) => ({
      id: id(e.knowledgeId, e.name),
      label: e.name,
      group: group.get(id(e.knowledgeId, e.name)) ?? "-",
      title: `${e.type}\n${e.description}`,
    }));
    const links = edges.map((e) => ({
      from: id(e.knowledgeId, e.source),
      to: id(e.knowledgeId, e.target),
      label: e.relation,
      arrows: "to",
    }));

    // "<" is escaped so that text from a document cannot close the script tag.
    const data = JSON.stringify({ nodes, edges: links }).replace(/</g, "\\u003c");
    writeFileSync(
      "graph.html",
      `<!doctype html>
<meta charset="utf-8">
<title>GraphRAG</title>
<script src="https://unpkg.com/vis-network@9.1.9/standalone/umd/vis-network.min.js"></script>
<body style="margin:0;font-family:sans-serif">
<input id="find" placeholder="พิมพ์ชื่อแล้วกด Enter" style="position:fixed;z-index:1;margin:12px;padding:8px;width:260px">
<div id="graph" style="height:100vh"></div>
<script>
const data = ${data};
const network = new vis.Network(document.getElementById("graph"), data, {
  nodes: { shape: "dot", size: 14, font: { size: 16 } },
  edges: { font: { size: 11, color: "#666" }, color: "#bbb" },
  interaction: { hover: true },
  physics: { solver: "forceAtlas2Based", stabilization: { iterations: 300 } },
});
document.getElementById("find").onchange = (event) => {
  const hit = data.nodes.find((n) => n.label.includes(event.target.value.trim().toLowerCase()));
  if (!hit) return;
  network.selectNodes([hit.id]);
  network.focus(hit.id, { scale: 1.4, animation: true });
};
</script>
`
    );
    console.log(`graph.html: ${nodes.length} entities, ${links.length} relations`);
  } finally {
    await closeConnection();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
