# GraphRAG

API ถามตอบจากเอกสาร โดยใช้ LLM สร้างกราฟความสัมพันธ์จากข้อความ แล้วใช้กราฟในการค้นหา
TypeScript, Express, MongoDB Atlas (รันในเครื่องด้วย Docker) และ [OpenRouter](https://openrouter.ai/)

## หลักการ

```
สร้างกราฟ:     chunk → LLM ดึง entity และความสัมพันธ์ → รวม entity → embedding
               → จัดกลุ่ม (Louvain) → LLM สรุปแต่ละกลุ่ม
Local search:  คำถาม → chunk และ entity ที่ใกล้ที่สุด → กราฟเติม chunk ที่เชื่อมข้อความเหล่านั้น
               → ความสัมพันธ์ + สรุปกลุ่ม → LLM
Global search: คำถาม → ให้ LLM หาประเด็นจากสรุปของทุกกลุ่ม → รวมเป็นคำตอบ
```

ต่างจาก Microsoft GraphRAG: จัดกลุ่มระดับเดียวด้วย Louvain (ของเดิมใช้ Leiden หลายระดับ) และรวม entity ด้วยชื่อ

## เริ่มใช้งาน

ต้องมี Node.js, Docker และ OpenRouter API key

```bash
cp .env.example .env    # ใส่ OPENROUTER_API_KEY (ถ้ามี .env แล้วไม่ต้องรัน)
npm ci
npm run db:up           # MongoDB ฐาน raggraph พอร์ต 27018
npm run seed            # ข้อมูลสุขภาพตัวอย่าง + index + กราฟ
npm start               # พอร์ตตาม PORT ใน .env (ค่าเริ่มต้น 3000)
```

`seed` แทนที่ข้อมูลตัวอย่างเดิม และยอมรันเฉพาะกับฐานข้อมูลในเครื่อง ข้อมูลตัวอย่างแต่งขึ้นเพื่อทดลอง ไม่ใช่คำแนะนำทางการแพทย์

## หน้าแชต

เปิด http://localhost:3000 (เปลี่ยนเลขพอร์ตตาม `PORT`) สร้าง session ใหม่ เปิดประวัติเดิม และเลือกโหมดค้นหาได้
ประวัติเก็บใน collection `chat_sessions` คำถามต่อเนื่องจะถูกเรียบเรียงให้สมบูรณ์ก่อนค้น (เรียกโมเดลเพิ่มหนึ่งครั้ง)

## ดูกราฟ

```bash
npm run graph:view && open graph.html
```

สีคือกลุ่ม ชี้ที่จุดเพื่อดูคำอธิบาย ต้องต่ออินเทอร์เน็ตเพื่อโหลด vis-network และต้องรันใหม่หลังสร้างกราฟใหม่

## API

ทุก endpoint เป็น `POST` ใต้ `/api` รับและตอบเป็น JSON

| Endpoint | หน้าที่ |
|---|---|
| `/graph-search` | local search คืน `entities`, `relations`, `communities`, `chunks` |
| `/graph-search-generate` | local search แล้วตอบ เหมาะกับคำถามเจาะจง |
| `/graph-global-generate` | global search แล้วตอบ เหมาะกับคำถามภาพรวม (ส่งแค่ `query`, `knowledgeIds`) |
| `/search`, `/search-and-generate` | vector search ไว้เทียบกับ GraphRAG |
| `/full-search`, `/full-search-generate` | full-text search |
| `/hybrid-search`, `/hybrid-search-generate` | vector + full-text (ต้องส่ง `weights`, `searchConfig`) |
| `/generate` | ตอบจาก `context` ที่ส่งมาเอง |

พารามิเตอร์: `query`, `knowledgeIds`, `indexName`, `topK` (graph search ค่าเริ่มต้น 5, กราฟเติมได้อีกไม่เกิน 3 chunk)
`indexName` คือ `chunk-embedding-cosine-1536` (full-search ใช้ `chunk-full-text-search`)

```bash
curl -X POST http://localhost:3000/api/graph-search-generate \
  -H "Content-Type: application/json" \
  -d '{"query":"นอนกรนเกี่ยวอะไรกับความดัน","knowledgeIds":["aaaaaaaaaaaaaaaaaaaaaaaa"],"indexName":"chunk-embedding-cosine-1536","topK":3}'

curl -X POST http://localhost:3000/api/graph-global-generate \
  -H "Content-Type: application/json" \
  -d '{"query":"ปัจจัยเสี่ยงอะไรที่ส่งผลต่อหลายโรค","knowledgeIds":["aaaaaaaaaaaaaaaaaaaaaaaa"]}'
```

## ข้อมูลในฐาน

`<COLLECTION_NAME>` ค่าเริ่มต้นคือ `chunks`

| Collection | ฟิลด์หลัก |
|---|---|
| `chunks` | `knowledgeId`, `chunkIndex`, `content`, `keywords`, `embedding`, `deleted`, `createdBy`, `updatedBy` |
| `chunks_entities` | `name`, `type`, `description`, `embedding`, `chunkIds` |
| `chunks_graph` | `source`, `relation`, `target`, `chunkId` |
| `chunks_communities` | `title`, `summary`, `entities` |

ใช้กับข้อมูลของตัวเอง: ใส่ chunk พร้อม embedding แล้วรัน `npm run build-graph -- <knowledgeId>` แต่ละ `knowledgeId` มีกราฟแยกกัน และต้องรันใหม่เมื่อ chunk เปลี่ยนหรือถูกลบ

## โครงสร้าง

```
src/
├── index.ts, routes/v1/api.ts     เซิร์ฟเวอร์, endpoint และ prompt ตอบคำถาม
├── seed.ts, build-graph.ts        คำสั่งใส่ข้อมูลตัวอย่างและสร้างกราฟ
├── services/graph.build.ts        สร้าง entity, ความสัมพันธ์ และสรุปกลุ่ม
├── services/search.graph.ts       local และ global search
├── services/search.*.ts           vector, full-text, hybrid
├── services/gen.openrouter.ts     เรียกโมเดล
└── models/                        schema ของ chunk และกราฟ
```

## ข้อจำกัด

- API ไม่มีการยืนยันตัวตน ห้ามเปิดสู่อินเทอร์เน็ต
- prompt สั่งให้ตอบจากข้อมูลเท่านั้น แต่ LLM ยังพลาดได้
- local search คำนวณความใกล้ของทุก entity และ chunk ในแอป เหมาะกับข้อมูลไม่กี่พันจุด
- `/search` ไม่กรอง chunk ที่ `deleted: true`
- `npm run eval` ทดสอบการดึงข้อมูลและการตอบเมื่อไม่มีข้อมูล ด้วยคำถาม 13 ข้อบนข้อมูลตัวอย่าง (เรียกโมเดลจริง มีค่าใช้จ่าย)
