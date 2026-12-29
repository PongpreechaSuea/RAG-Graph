// GraphRAG demo: in-memory database with made-up data, real Azure OpenAI. Run from the project root: node demo/run.js
const root = process.cwd(), req = require('module').createRequire(root + '/package.json');
req('dotenv').config();
process.env.MONGODB_URI = 'unused-in-demo';
req('ts-node').register({ transpileOnly: true });
const { ObjectId } = req('mongodb');
const stub = (p, exports) => { const f = req.resolve(root + '/src/' + p); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };

const K = new ObjectId(), user = new ObjectId();
const chunks = [
  'การคืนสินค้าโซฟารุ่นเมฆา ต้องได้รับอนุมัติจากฝ่ายควบคุมคุณภาพก่อน',
  'ฝ่ายควบคุมคุณภาพมีคุณสมชายเป็นหัวหน้าฝ่าย',
  'คุณสมชายเข้าสำนักงานเฉพาะวันอังคารและวันพฤหัสบดี',
  'โต๊ะอาหารรุ่นธารา ผลิตจากไม้ยางพารา รับประกันโครงสร้าง 1 ปี',
  'การจัดส่งในกรุงเทพใช้เวลา 3 วันทำการ',
  'ฝ่ายบัญชีคืนเงินให้ลูกค้าภายใน 14 วัน',
  'เตียงรุ่นจันทรา มีสีขาวและสีโอ๊ค',
  'พนักงานลาพักร้อนต้องแจ้งล่วงหน้า 7 วัน',
].map((content, chunkIndex) => ({ _id: new ObjectId(), knowledgeId: K, chunkIndex, content, createdBy: user, updatedBy: user }));

let edges = [];
const match = (q, d) => Object.entries(q).every(([k, v]) =>
  k === '$or' ? v.some((s) => match(s, d))
  : v && v.$in ? v.$in.map(String).includes(String(d[k]))
  : v && v.$nin ? !v.$nin.map(String).includes(String(d[k]))
  : v && '$ne' in v ? d[k] !== v.$ne : String(d[k]) === String(v));
const rows = (r) => ({ select: () => rows(r), limit: (n) => rows(r.slice(0, n)), lean: async () => r });
const cosine = (a, b) => { let d = 0, x = 0, y = 0; a.forEach((v, i) => { d += v * b[i]; x += v * v; y += b[i] * b[i]; }); return d / Math.sqrt(x * y); };

stub('models/edge.model', { Edge: {
  find: (q) => rows(edges.filter((e) => match(q, e))),
  deleteMany: async (q) => { edges = edges.filter((e) => !match(q, e)); },
  insertMany: async (r) => { edges.push(...r); },
} });
stub('models/chunk.model', { Chunk: {
  find: (q) => rows(chunks.filter((c) => match(q, c))),
  aggregate: async ([{ $vectorSearch: s }]) => chunks
    .map((c) => ({ ...c, score: (1 + cosine(s.queryVector, c.embedding)) / 2 })) // Atlas cosine score
    .filter((c) => c.score > 0.6).sort((a, b) => b.score - a.score).slice(0, s.limit),
} });

(async () => {
  const { generateEmbeddings } = req('./src/services/gen.azure.ts');
  for (const c of chunks) c.embedding = await generateEmbeddings(c.content);
  await req('./src/services/search.graph.ts').buildGraph([String(K)]);
  console.log('\n== graph');
  for (const e of edges) console.log(`[${chunks.findIndex((c) => c._id.equals(e.chunkId))}] ${e.source} - ${e.relation} - ${e.target}`);

  const express = req('express'), app = express();
  app.use(express.json()); app.use(req(root + '/src/routes/v1/api.ts').default);
  const server = app.listen(0, async () => {
    const post = async (path, body) => (await fetch(`http://127.0.0.1:${server.address().port}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    const query = 'จะคืนโซฟารุ่นเมฆา ต้องให้ใครเป็นคนอนุมัติ';
    for (const topK of [1, 3]) {
      const body = { knowledgeIds: [String(K)], query, indexName: 'demo', topK };
      console.log(`\n== topK ${topK}: ${query}`);
      for (const path of ['search', 'graph-search'])
        console.log(path, 'chunks:', (await post(path, body)).chunks?.data.map((c) => chunks.findIndex((x) => String(x._id) === c.chunkId) + (c.via ? ':' + c.via : '')).join(' '));
      for (const path of ['search-and-generate', 'graph-search-generate'])
        console.log(path, '->', (await post(path, body)).resultMessage);
    }
    server.close();
  });
})().catch((e) => { console.error(e.message); process.exit(1); });
