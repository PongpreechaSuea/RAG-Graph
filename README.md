# GraphRAG

ระบบถามตอบจากเอกสาร (RAG) ที่ใช้ LLM สร้าง**กราฟความสัมพันธ์**จากข้อความ แล้วใช้กราฟช่วยค้นหาข้อมูลที่เกี่ยวโยงกัน
มีหน้าแชต, REST API และเครื่องมือดูกราฟ

**เทคโนโลยี:** TypeScript, Express, MongoDB Atlas Local (Docker), [OpenRouter](https://openrouter.ai/), graphology (Louvain), vis-network

## สารบัญ

- [หลักการ](#หลักการ)
- [เริ่มใช้งาน](#เริ่มใช้งาน)
- [การตั้งค่า](#การตั้งค่า)
- [หน้าแชต](#หน้าแชต)
- [วิธีค้นหา](#วิธีค้นหา)
- [API](#api)
- [ข้อมูลในฐาน](#ข้อมูลในฐาน)
- [ใช้กับข้อมูลของตัวเอง](#ใช้กับข้อมูลของตัวเอง)
- [ดูกราฟ](#ดูกราฟ)
- [ทดสอบ](#ทดสอบ)
- [โครงสร้างโปรเจกต์](#โครงสร้างโปรเจกต์)
- [แก้ปัญหา](#แก้ปัญหา)
- [ข้อจำกัดและความปลอดภัย](#ข้อจำกัดและความปลอดภัย)

## หลักการ

RAG ทั่วไปเลือกเฉพาะข้อความที่**คล้ายคำถาม** ข้อมูลที่จำเป็นแต่เขียนคนละเรื่องจึงหลุดไป

```
ถาม: นอนกรนเกี่ยวอะไรกับความดัน

ข้อ A: ภาวะหยุดหายใจขณะหลับทำให้นอนกรน            ← คล้ายคำถาม
ข้อ B: ภาวะหยุดหายใจขณะหลับเพิ่มเสี่ยงความดันสูง    ← เชื่อมกับ A ด้วยสิ่งเดียวกัน
```

GraphRAG ทำงานสองช่วง

**1. สร้างกราฟ (ทำครั้งเดียว และทำใหม่เมื่อข้อมูลเปลี่ยน)**

```
chunk ──► LLM ดึง entity และความสัมพันธ์ ──► รวม entity ชื่อเดียวกัน ──► embedding ของ entity
      ──► จัดกลุ่ม entity ที่เชื่อมกันแน่น (Louvain) ──► LLM สรุปแต่ละกลุ่ม
```

**2. ตอบคำถาม** มี 2 แบบ คือ local (เจาะจง) และ global (ภาพรวม) ดู [วิธีค้นหา](#วิธีค้นหา)

ต่างจาก Microsoft GraphRAG: จัดกลุ่มระดับเดียวด้วย Louvain (ของเดิมใช้ Leiden หลายระดับ) และรวม entity ด้วยชื่อที่ตรงกัน

## เริ่มใช้งาน

### สิ่งที่ต้องมี

- Node.js (ทดสอบบน 22)
- Docker Desktop หรือ Docker Engine พร้อม Compose
- [OpenRouter API key](https://openrouter.ai/keys) ของบัญชีที่มีเครดิต

### ติดตั้ง

```bash
cp .env.example .env    # แล้วใส่ OPENROUTER_API_KEY (ถ้ามี .env แล้วไม่ต้องรัน)
npm ci
npm run db:up           # สร้าง MongoDB ฐาน raggraph ที่พอร์ต 27018
npm run seed            # ใส่ข้อมูลสุขภาพตัวอย่าง สร้าง index และกราฟ
npm start               # เปิดเซิร์ฟเวอร์
```

เปิด http://localhost:8000 (ตาม `PORT` ใน `.env`)

`seed` แทนที่ข้อมูลตัวอย่างชุดเดิม และยอมรันเฉพาะกับฐานข้อมูลในเครื่อง ข้อมูลตัวอย่าง**แต่งขึ้นเพื่อทดลอง ไม่ใช่คำแนะนำทางการแพทย์**

### ครั้งต่อไป

ข้อมูลเก็บใน Docker volume จึงไม่ต้อง `seed` ซ้ำ

```bash
npm run db:up && npm start
```

หยุดเซิร์ฟเวอร์ด้วย `Ctrl+C` และหยุดฐานข้อมูลด้วย `docker compose stop`
(`docker compose down -v` จะ**ลบข้อมูลทั้งหมด**)

### คำสั่งทั้งหมด

| คำสั่ง | หน้าที่ | เรียกโมเดล |
|---|---|:-:|
| `npm start` | เปิด API และหน้าแชต | เมื่อมีคำถาม |
| `npm run db:up` | เปิด MongoDB | |
| `npm run seed` | ใส่ข้อมูลตัวอย่าง + index + กราฟ | ✓ |
| `npm run build-graph -- <knowledgeId> [...]` | สร้างกราฟใหม่ | ✓ |
| `npm run graph:view` | สร้าง `graph.html` | |
| `npm run eval` | รันชุดทดสอบ | ✓ |

คำสั่งที่เรียกโมเดลมีค่าใช้จ่ายตามราคาของ OpenRouter

## การตั้งค่า

ตั้งใน `.env` (ไม่ถูกเก็บใน git)

| ตัวแปร | ค่าใน `.env.example` | คำอธิบาย |
|---|---|---|
| `OPENROUTER_API_KEY` | (ว่าง) | **ต้องใส่** |
| `OPENROUTER_BASE_URL` | ไม่ได้ระบุ | ค่าเริ่มต้น `https://openrouter.ai/api/v1` |
| `MONGODB_URI` | `mongodb://localhost:27018/raggraph?directConnection=true` | **ต้องมี** |
| `COLLECTION_NAME` | `chunks` | ชื่อ collection ของข้อความ และคำนำหน้าของ collection กราฟ |
| `MODEL_GENERATE` | `openai/gpt-4o-mini` | โมเดลดึงกราฟ สรุป และตอบ |
| `MODEL_EMBEDDING` | `openai/text-embedding-3-small` | โมเดล embedding (1536 มิติ) |
| `TEMPERATURE` | `0.2` | ความหลากหลายของคำตอบ (ถ้าไม่ระบุใช้ 0.5) |
| `PORT` | `8000` | พอร์ตของเซิร์ฟเวอร์ (ถ้าไม่ระบุใช้ 3000) |

ถ้าเปลี่ยน `MODEL_EMBEDDING` ต้องทำ embedding ใหม่ทั้งหมด (`seed` และ `build-graph`) และถ้าจำนวนมิติเปลี่ยน ต้องแก้ `numDimensions` ใน `src/seed.ts` แล้วสร้าง vector index ใหม่

## หน้าแชต

- **สร้าง session:** ปุ่ม "+ แชตใหม่" หรือพิมพ์คำถามได้เลย ชื่อ session คือคำถามแรก
- **ประวัติ:** แถบซ้าย คลิกเพื่อเปิดกลับมาคุยต่อ เก็บใน collection `chat_sessions`
- **โหมด:** GraphRAG (เจาะจง), GraphRAG (ภาพรวม), Vector (ไม่ใช้กราฟ)
- **ที่มาของคำตอบ:** กด "ข้อมูลที่ใช้" เพื่อดูข้อความและความสัมพันธ์ (โหมดภาพรวมไม่มี)

คำถามต่อเนื่อง เช่น "แล้วต้องทำยังไง" จะถูกเรียบเรียงให้สมบูรณ์จาก 6 ข้อความล่าสุดก่อนค้น (เรียกโมเดลเพิ่มหนึ่งครั้ง) อาจตีความคลาดได้ พิมพ์ให้เจาะจงจะได้ผลดีกว่า

หน้าแชตค้นทุก `knowledgeId` ที่มีในฐาน

## วิธีค้นหา

### Local search (คำถามเจาะจง)

1. หา**ข้อความ**ที่ใกล้คำถามที่สุด สูงสุด `topK` ข้อ (ค่าเริ่มต้น 5)
2. หา **entity** ที่ใกล้คำถาม สูงสุด `topK × 2` จุด (อย่างน้อย 5)
3. ทั้งสองอย่าง: หลังสองอันดับแรก ตัดอันที่คะแนนต่ำกว่า 70% ของอันดับหนึ่ง
4. **กราฟเติมข้อความ**ที่เชื่อมผลข้างต้นอีกไม่เกิน 3 ข้อ โดย entity ที่ปรากฏในข้อความน้อยมีน้ำหนักมากกว่า
5. รวมความสัมพันธ์ (ไม่เกิน 50) และสรุปกลุ่ม (ไม่เกิน 2) แล้วให้ LLM ตอบ

### Global search (คำถามภาพรวม)

1. ให้ LLM อ่านสรุปกลุ่มทั้งหมด ครั้งละ 8 กลุ่ม แล้วดึงประเด็นพร้อมคะแนน 1–100
2. เลือก 30 ประเด็นคะแนนสูงสุด แล้วให้ LLM ตอบ

อ่านจากสรุป ไม่ได้อ่านข้อความต้นฉบับ จึงอาจไม่มีรายละเอียดปลีกย่อย

### เลือกโหมดไหน

| คำถาม | โหมด |
|---|---|
| "กินไอบูโพรเฟนบ่อยอันตรายไหม" | local |
| "ปัจจัยเสี่ยงอะไรที่ส่งผลต่อหลายโรค" | global |
| เปรียบเทียบว่ากราฟช่วยแค่ไหน | vector |

### คำตอบ

prompt สั่งให้ใช้เฉพาะข้อมูลที่ค้นได้ ถ้าไม่มีจะตอบว่า "ข้อมูลที่มีไม่ได้กล่าวถึงเรื่องนี้" แก้ prompt ได้ที่ `src/routes/v1/api.ts`

## API

รับและตอบเป็น JSON ยังไม่มีการยืนยันตัวตน

### ถามตอบ (`POST /api/...`)

| Endpoint | หน้าที่ |
|---|---|
| `/graph-search` | local search คืนข้อมูลที่ค้นได้ |
| `/graph-search-generate` | local search แล้วตอบ |
| `/graph-global-generate` | global search แล้วตอบ |
| `/search`, `/search-and-generate` | vector search (ตัดผลที่คะแนนไม่เกิน 0.6) |
| `/full-search`, `/full-search-generate` | full-text search ภาษาไทย |
| `/hybrid-search`, `/hybrid-search-generate` | vector + full-text รวมอันดับ |
| `/generate` | ตอบจาก `context` ที่ส่งมาเอง |

พารามิเตอร์

| ชื่อ | ใช้กับ | คำอธิบาย |
|---|---|---|
| `query` | ทุก endpoint | คำถาม |
| `knowledgeIds` | ค้นหาทุกแบบ | array ของ ObjectId |
| `indexName` | vector, hybrid, full-text | `chunk-embedding-cosine-1536` (full-text ใช้ `chunk-full-text-search`) |
| `topK` | ไม่บังคับ | จำนวนผล (graph ค่าเริ่มต้น 5, แบบอื่น 3) |
| `weights`, `searchConfig` | hybrid (**ต้องส่ง**) | น้ำหนักและค่ารวมอันดับ |
| `context` | `/generate` | ข้อความอ้างอิง |

**ตัวอย่าง** (ข้อมูลตัวอย่างใช้ `knowledgeId` = `aaaaaaaaaaaaaaaaaaaaaaaa`)

```bash
curl -X POST http://localhost:8000/api/graph-search-generate \
  -H "Content-Type: application/json" \
  -d '{"query":"นอนกรนเกี่ยวอะไรกับความดัน","knowledgeIds":["aaaaaaaaaaaaaaaaaaaaaaaa"]}'
```

```bash
curl -X POST http://localhost:8000/api/graph-global-generate \
  -H "Content-Type: application/json" \
  -d '{"query":"ปัจจัยเสี่ยงอะไรที่ส่งผลต่อหลายโรค","knowledgeIds":["aaaaaaaaaaaaaaaaaaaaaaaa"]}'
```

```bash
curl -X POST http://localhost:8000/api/hybrid-search \
  -H "Content-Type: application/json" \
  -d '{"query":"โซเดียม","knowledgeIds":["aaaaaaaaaaaaaaaaaaaaaaaa"],"indexName":"chunk-embedding-cosine-1536","topK":5,"weights":{"textWeight":0.6,"vectorWeight":0.4},"searchConfig":{"rankScore":60,"multiplier":2}}'
```

คำตอบของ endpoint ที่ลงท้ายด้วย generate

```json
{
  "resultMessage": "...",
  "temperature": 0.2,
  "tokens": { "queryTokens": 0, "inputTokens": 0, "outputTokens": 0, "usageTokens": 0 }
}
```

จำนวน token เป็นค่าประมาณ ไม่ใช่ยอดที่ OpenRouter คิดเงิน

`/graph-search` คืน `entities`, `relations`, `communities` และ `chunks.data` โดยแต่ละข้อมี `via` เป็น `vector` (ตรงกับคำถาม) หรือ `graph` (กราฟเติมให้)

เมื่อผิดพลาดจะได้ HTTP 500 พร้อม `{"error": "..."}` รายละเอียดอยู่ใน log ของเซิร์ฟเวอร์

### Session ของแชต (`/api/sessions`)

| Method และ path | หน้าที่ |
|---|---|
| `GET /api/sessions` | รายการ session |
| `POST /api/sessions` | สร้าง session |
| `GET /api/sessions/:id` | ประวัติของ session |
| `POST /api/sessions/:id/messages` | ถาม ส่ง `{"query":"...","mode":"local"}` โดย `mode` คือ `local`, `global` หรือ `vector` |

## ข้อมูลในฐาน

ชื่อ collection ตามค่าเริ่มต้น

| Collection | ฟิลด์หลัก | สร้างโดย |
|---|---|---|
| `chunks` | `knowledgeId`, `chunkIndex`, `content`, `keywords`, `embedding`, `deleted`, `createdBy`, `updatedBy` | คุณ หรือ `seed` |
| `chunks_entities` | `knowledgeId`, `name`, `type`, `description`, `embedding`, `chunkIds` | `build-graph` |
| `chunks_graph` | `knowledgeId`, `chunkId`, `source`, `relation`, `target` | `build-graph` |
| `chunks_communities` | `knowledgeId`, `title`, `summary`, `entities` | `build-graph` |
| `chat_sessions` | `title`, `messages`, `createdAt`, `updatedAt` | หน้าแชต |

ตัวอย่าง

```json
// chunks
{ "knowledgeId": "aaaaaaaaaaaaaaaaaaaaaaaa", "chunkIndex": 0, "content": "...", "embedding": [0.01, "... 1536 ค่า"], "deleted": false }
// chunks_entities
{ "name": "โซเดียม", "type": "...", "description": "...", "chunkIds": ["..."] }
// chunks_graph
{ "source": "โซเดียม", "relation": "เป็นส่วนประกอบใน", "target": "น้ำปลา", "chunkId": "..." }
// chunks_communities
{ "title": "...", "summary": "...", "entities": ["โซเดียม", "น้ำปลา"] }
```

## ใช้กับข้อมูลของตัวเอง

1. ตัดเอกสารเป็น chunk แล้วใส่ลง collection `chunks` พร้อม `embedding` จากโมเดลเดียวกับ `MODEL_EMBEDDING` (โปรเจกต์นี้ไม่มีตัวตัดเอกสารหรือนำเข้าไฟล์)
2. ใส่ `createdBy` และ `updatedBy` เป็น ObjectId ด้วย ไม่เช่นนั้น vector และ full-text search จะ error
3. ต้องมี search index ทั้งสองตัว (`seed` สร้างให้ ถ้าเป็นฐานใหม่ให้ดูนิยามใน `src/seed.ts`)
4. สร้างกราฟ: `npm run build-graph -- <knowledgeId>`

แต่ละ `knowledgeId` มีกราฟแยกกัน และต้องสร้างใหม่เมื่อ chunk เพิ่ม แก้ หรือลบ ถ้ามี chunk ใดดึงข้อมูลไม่สำเร็จ กราฟเดิมจะไม่ถูกแทนที่

การสร้างกราฟเรียกโมเดลประมาณ 1 ครั้งต่อ chunk บวก embedding 1 ครั้งต่อ entity และสรุป 1 ครั้งต่อกลุ่ม และทำทีละ chunk จึงช้าเมื่อข้อมูลมาก

## ดูกราฟ

```bash
npm run graph:view && open graph.html   # open ใช้บน macOS
```

สีคือกลุ่ม ชี้ที่จุดเพื่อดูคำอธิบาย พิมพ์ชื่อในช่องค้นหาแล้วกด Enter ต้องต่ออินเทอร์เน็ตเพื่อโหลด vis-network และต้องรันใหม่หลังสร้างกราฟใหม่

## ทดสอบ

```bash
npm run eval
```

ต้อง `seed` ข้อมูลตัวอย่างก่อน มี 13 คำถาม ตรวจว่า

- ข้อความที่ต้องใช้ถูกดึงมาจริง
- คำถามที่ไม่มีคำตอบ ระบบบอกว่าไม่มี
- ไม่มีเรื่องที่ไม่เกี่ยวปนในคำตอบ

เรียกโมเดลจริง ผลจึงอาจต่างกันเล็กน้อยในแต่ละรอบ ค่าต่าง ๆ ของการค้นหาปรับจากชุดคำถามนี้ ผ่านครบจึงไม่ได้แปลว่าคำถามอื่นจะถูกทั้งหมด

## โครงสร้างโปรเจกต์

```
public/index.html                หน้าแชต
src/
├── index.ts                     เซิร์ฟเวอร์
├── routes/v1/api.ts             endpoint และ prompt ตอบคำถาม
├── routes/v1/chat.ts            session ของแชต
├── services/
│   ├── graph.build.ts           สร้าง entity, ความสัมพันธ์ และสรุปกลุ่ม
│   ├── search.graph.ts          local และ global search
│   ├── search.database.ts       vector search
│   ├── search.fulltext.ts       full-text search
│   ├── search.hybrid.ts         hybrid search
│   ├── gen.openrouter.ts        เรียกโมเดล
│   └── connect.database.ts      เชื่อมต่อ MongoDB
├── models/                      schema ของ chunk, กราฟ และ session
├── types/                       type ของ request และ response
├── config/environment.ts        อ่านค่าจาก .env
├── seed.ts, sample-data.ts      ข้อมูลตัวอย่าง
├── build-graph.ts               คำสั่งสร้างกราฟ
├── export-graph.ts              สร้าง graph.html
└── eval.ts                      ชุดทดสอบ
docker-compose.yml               MongoDB Atlas Local
```

## แก้ปัญหา

| อาการ | สาเหตุและวิธีแก้ |
|---|---|
| `EADDRINUSE` | มีเซิร์ฟเวอร์ใช้พอร์ตนั้นอยู่ ปิดตัวเดิมหรือเปลี่ยน `PORT` |
| `db:up` ไม่สำเร็จ | ตรวจว่า Docker รันอยู่ และพอร์ต 27018 ว่าง |
| `OPENROUTER_API_KEY is not defined` | ยังไม่ได้ใส่ key ใน `.env` |
| `seed only runs against a localhost MONGODB_URI` | `seed` ไม่ยอมเขียนทับฐานข้อมูลภายนอก |
| HTTP 500 ตอนถาม | ดู log ของเซิร์ฟเวอร์ เช่น key ผิด หรือเครดิตหมด |
| แก้โค้ดแล้วผลไม่เปลี่ยน | ต้องรีสตาร์ต `npm start` |

## ข้อจำกัดและความปลอดภัย

- **ไม่มีการยืนยันตัวตน** เซิร์ฟเวอร์รับการเชื่อมต่อจากเครื่องอื่นในเครือข่ายเดียวกันได้ ใครเข้าถึงได้ก็อ่านประวัติแชตและใช้เครดิตของคุณได้ ใช้ทดลองในเครือข่ายที่ไว้ใจเท่านั้น
- LLM ยังตอบผิดได้ แม้ prompt สั่งให้ใช้เฉพาะข้อมูล
- local search โหลด entity และ chunk ทั้งหมดมาคำนวณในแอป เหมาะกับข้อมูลหลักพัน
- global search เรียกโมเดลมากขึ้นตามจำนวนกลุ่ม
- entity ความหมายเดียวกันแต่ชื่อต่างกันจะไม่ถูกรวม
- `/search` ไม่กรอง chunk ที่ `deleted: true`
- อย่า commit `.env` และอย่าส่ง API key ในแชตหรือ issue
