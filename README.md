# GraphRAG

ต่อยอดจากโปรเจกต์ Retrieval-Augmented Generation (RAG) โดยเพิ่มกราฟความสัมพันธ์ระหว่างข้อมูลใน chunk

## GraphRAG

```
สร้างกราฟ: chunk → LLM ดึง (ต้นทาง, ความสัมพันธ์, ปลายทาง) → collection <COLLECTION_NAME>_graph
ค้นหา:    vector search → entity ของ chunk ที่เจอ → chunk อื่นที่มี entity เดียวกัน (1 hop) → LLM
```

สร้างกราฟก่อนใช้งาน (เรียก LLM หนึ่งครั้งต่อ chunk จึงมีค่าใช้จ่าย):

```bash
npm run build-graph -- <knowledgeId> [<knowledgeId> ...]
```

รันซ้ำได้ ควรรันใหม่เมื่อข้อมูลใน chunk เปลี่ยน คำสั่งนี้เขียนเฉพาะ collection ของกราฟ ไม่แก้ chunk เดิม

| Endpoint | หน้าที่ |
|---|---|
| `POST /api/graph-search` | คืน chunk (`via` บอกว่าเจอจาก `vector` หรือ `graph`) และ `relations` |
| `POST /api/graph-search-generate` | ค้นแบบเดียวกันแล้วให้ LLM ตอบ |

ลองได้โดยไม่ต้องมีฐานข้อมูลด้วย `node demo/run.js` (ข้อมูลสมมติในหน่วยความจำ แต่เรียก Azure OpenAI จริง จึงต้องตั้งค่า `.env` ของ Azure)

พารามิเตอร์เหมือน `/api/search` โดย `topK` คือจำนวนสูงสุดของ chunk จาก vector และจากกราฟอย่างละเท่านี้

ข้อจำกัด: ยังไม่มีการจัดกลุ่ม community และสรุปภาพรวมทั้งคลัง (global search) การจับคู่ entity ใช้ชื่อที่ตรงกันเท่านั้น และถ้า vector search ไม่เจออะไร กราฟก็ไม่ช่วย

API สำหรับถามตอบจากเอกสารภายในองค์กร ระบบค้นข้อความส่วนที่เกี่ยวข้อง (chunk) จาก MongoDB Atlas แล้วส่งให้โมเดลบน Azure OpenAI ตอบ

เขียนด้วย TypeScript, Express, Mongoose และ LangChain

## สารบัญ

- [การทำงาน](#การทำงาน)
- [โครงสร้างโปรเจกต์](#โครงสร้างโปรเจกต์)
- [การติดตั้ง](#การติดตั้ง)
- [การตั้งค่า](#การตั้งค่า)
- [ฐานข้อมูลและ index](#ฐานข้อมูลและ-index)
- [การรัน](#การรัน)
- [API](#api)
- [วิธีการค้นหา](#วิธีการค้นหา)
- [ข้อจำกัดและบั๊กที่ทราบ](#ข้อจำกัดและบั๊กที่ทราบ)
- [ความปลอดภัย](#ความปลอดภัย)

## การทำงาน

```
เตรียมข้อมูล:  เอกสาร → แบ่ง chunk → embedding → MongoDB
ถามตอบ:       คำถาม → ค้น chunk → ประกอบ prompt → LLM → คำตอบ
```

โปรเจกต์นี้ทำเฉพาะขั้นถามตอบ ส่วนการเตรียมข้อมูลอยู่ในโปรเจกต์ `rag-demo-mongo` (Python) ที่อยู่โฟลเดอร์ข้างกัน

## โครงสร้างโปรเจกต์

```
src/
├── index.ts                  จุดเริ่มของเซิร์ฟเวอร์
├── main.ts                   สคริปต์ทดลองถามหนึ่งคำถามจาก command line
├── config/environment.ts     อ่านค่าจาก .env
├── models/chunk.model.ts     schema ของ chunk
├── routes/v1/api.ts          endpoint ทั้งหมดและ prompt
├── services/
│   ├── connect.database.ts   เชื่อมต่อ MongoDB
│   ├── gen.azure.ts          embedding, LLM และการนับ token
│   ├── search.database.ts    vector search
│   ├── search.fulltext.ts    full-text search
│   ├── search.hybrid.ts      hybrid search
│   └── algorithm/            โค้ดทดลอง (API ไม่ได้เรียกใช้)
├── types/                    type ของ input และ output
└── utils/price.gen.ts        คำนวณค่าใช้จ่าย (API ยังไม่ได้เรียกใช้)
search-index.json             ตัวอย่างนิยาม Atlas Search index
```

## การติดตั้ง

สิ่งที่ต้องมี:

- Node.js (พัฒนาและตรวจด้วย v22)
- MongoDB Atlas ที่ใช้ Atlas Search และ Vector Search ได้
- Azure OpenAI ที่ deploy ทั้งโมเดลตอบคำถามและโมเดล embedding แล้ว

```bash
npm ci
```

## การตั้งค่า

คัดลอก `.env.example` เป็น `.env` (`cp .env.example .env`) แล้วใส่ค่าจริง:

```env
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/<database>
COLLECTION_NAME=chunks

AZURE_OPENAI_API_KEY=<key>
AZURE_OPENAI_ENDPOINT=https://<resource>.openai.azure.com/
AZURE_OPENAI_API_VERSION=<api-version>

MODEL_GENERATE=gpt-4o-mini
MODEL_EMBEDDING=text-embedding-3-small
TEMPERATURE=0.5

PORT=3000
```

| ตัวแปร | จำเป็น | ค่าเริ่มต้น | ความหมาย |
|---|---|---|---|
| `MONGODB_URI` | ใช่ | - | connection string รวมชื่อฐานข้อมูล |
| `AZURE_OPENAI_API_KEY` | ใช่ | - | key ของ Azure OpenAI |
| `AZURE_OPENAI_ENDPOINT` | ใช่ | - | ใช้ส่วนแรกของ hostname เป็นชื่อ instance |
| `AZURE_OPENAI_API_VERSION` | ใช่ | - | เวอร์ชันของ API |
| `COLLECTION_NAME` | ไม่ | `chunks` | collection ที่เก็บ chunk |
| `MODEL_GENERATE` | ไม่ | `gpt-4o-mini` | ชื่อ deployment ของโมเดลตอบคำถาม |
| `MODEL_EMBEDDING` | ไม่ | `text-embedding-3-small` | โมเดล embedding |
| `TEMPERATURE` | ไม่ | `0.5` | ความหลากหลายของคำตอบ |
| `PORT` | ไม่ | `3000` | พอร์ตของเซิร์ฟเวอร์ |

`MODEL_GENERATE` ต้องตรงกับชื่อ deployment บน Azure และต้องเป็นชื่อโมเดลที่ `tiktoken` รู้จักด้วย เพราะใช้ค่าเดียวกันนับ token

## ฐานข้อมูลและ index

### รูปแบบเอกสาร chunk

| ฟิลด์ | ชนิด | ความหมาย |
|---|---|---|
| `_id` | ObjectId | รหัส chunk |
| `knowledgeId` | ObjectId | ชุดความรู้ที่ chunk สังกัด |
| `chunkIndex` | Number | ลำดับของ chunk |
| `content` | String | ข้อความ |
| `keywords` | String | คำสำคัญ |
| `embedding` | Number[] | เวกเตอร์ของข้อความ (1536 มิติสำหรับ `text-embedding-3-small`) |
| `deleted` | Boolean | `true` คือลบแล้ว |
| `createdBy`, `updatedBy` | ObjectId | ผู้สร้างและผู้แก้ไข ต้องมีค่าเสมอ |

### ตัวอย่างข้อมูล

หนึ่งเอกสารใน collection คือข้อความหนึ่งส่วน (chunk) ที่ตัดมาจากเอกสารต้นฉบับ ค่าด้านล่างเป็นข้อมูลสมมติ:

```json
{
  "_id": { "$oid": "000000000000000000000001" },
  "knowledgeId": { "$oid": "000000000000000000000002" },
  "chunkIndex": 0,
  "keywords": "คืนสินค้า, เปลี่ยนสินค้า",
  "content": "ลูกค้าแจ้งคืนสินค้าได้ภายใน 7 วันนับจากวันรับสินค้า พร้อมใบเสร็จ",
  "embedding": [0.0123, -0.0456, 0.0789],
  "deleted": false,
  "createdBy": { "$oid": "000000000000000000000003" },
  "updatedBy": { "$oid": "000000000000000000000003" }
}
```

`embedding` ในตัวอย่างย่อเหลือ 3 ตัวเลข ของจริงต้องมี 1536 ตัว จึงนำตัวอย่างนี้ไป import แล้วค้นด้วย vector ไม่ได้

### ข้อมูลแต่ละฟิลด์ถูกใช้อย่างไร

- **`content`** ใช้ค้นแบบ full-text และเป็น context ที่ส่งให้โมเดลตอบ
- **`keywords`** ใช้ค้นแบบ full-text ร่วมกับ `content`
- **`embedding`** ใช้ค้นแบบ vector สร้างจากข้อความของ chunk ด้วยโมเดลเดียวกับ `MODEL_EMBEDDING`
- **`knowledgeId`** จัดกลุ่ม chunk เป็นชุดความรู้ ตรงกับ `knowledgeIds` ใน request
- **`chunkIndex`** ลำดับของ chunk ส่งกลับในผลการค้น
- **`deleted`** full-text และ hybrid จะข้าม chunk ที่เป็น `true`

ค่า `_id` ของ chunk จะกลับมาในผลการค้นเป็น `chunkId`

### Vector index

ชื่อ index ส่งมากับ request (`indexName`) ตัวอย่างด้านล่างเขียนตามที่โค้ดใช้งาน ควรเทียบกับ index จริงบน Atlas:

```json
{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 1536, "similarity": "cosine" },
    { "type": "filter", "path": "knowledgeId" },
    { "type": "filter", "path": "deleted" }
  ]
}
```

ชื่อที่โค้ดตัวอย่างใช้คือ `chunk-embedding-cosine-1536`

### Full-text index

hybrid search ใช้ชื่อ `chunk-full-text-search` ซึ่งกำหนดตายตัวในโค้ด ส่วน `/full-search` ใช้ชื่อจาก `indexName`

```json
{
  "mappings": {
    "dynamic": true,
    "fields": {
      "keywords": {
        "type": "string",
        "analyzer": "lucene.standard",
        "multi": { "standard": { "type": "string", "analyzer": "lucene.thai" } }
      },
      "content": {
        "type": "string",
        "analyzer": "lucene.thai",
        "multi": { "standard": { "type": "string", "analyzer": "lucene.standard" } }
      }
    }
  }
}
```

## การรัน

```bash
npm start                  # เปิดเซิร์ฟเวอร์
npx ts-node src/main.ts    # ทดลองถามหนึ่งคำถาม
```

`main.ts` กำหนดคำถาม `knowledgeIds` และชื่อ index ไว้ในไฟล์ ให้แก้ก่อนใช้กับข้อมูลของคุณ

## API

ทุก endpoint เป็น `POST` รับและตอบเป็น JSON อยู่ใต้ `/api`

| Endpoint | หน้าที่ | ผลลัพธ์ |
|---|---|---|
| `/api/search` | vector search | chunk |
| `/api/search-and-generate` | vector search แล้วตอบ | คำตอบ |
| `/api/full-search` | full-text search | chunk |
| `/api/full-search-generate` | full-text search แล้วตอบ | คำตอบ |
| `/api/hybrid-search` | hybrid search | chunk |
| `/api/hybrid-search-generate` | hybrid search แล้วตอบ | คำตอบ |
| `/api/generate` | ตอบจาก context ที่ส่งมาเอง ไม่ค้นฐานข้อมูล | คำตอบ |

### พารามิเตอร์ของการค้นหา

| ชื่อ | ชนิด | จำเป็น | ความหมาย |
|---|---|---|---|
| `query` | string | ใช่ | คำถาม |
| `knowledgeIds` | string[] | ใช่ | ชุดความรู้ที่ให้ค้น |
| `indexName` | string | ใช่ | ชื่อ index |
| `topK` | number | ไม่ | จำนวนผลลัพธ์ ค่าเริ่มต้น 3 |
| `weights.textWeight` | number | เฉพาะ hybrid | น้ำหนักของ full-text |
| `weights.vectorWeight` | number | เฉพาะ hybrid | น้ำหนักของ vector |
| `searchConfig.rankScore` | number | เฉพาะ hybrid | ค่าคงที่ของ RRF เช่น 60 |
| `searchConfig.multiplier` | number | เฉพาะ hybrid | ดึงตัวเลือกมาฝั่งละ `topK × multiplier` |

สำหรับ hybrid `indexName` หมายถึง vector index

### ตัวอย่าง: vector search

```bash
curl -X POST http://localhost:3000/api/search \
  -H "Content-Type: application/json" \
  -d '{
    "query": "ขั้นตอนการคืนสินค้าทำอย่างไร",
    "knowledgeIds": ["<knowledgeId>"],
    "indexName": "chunk-embedding-cosine-1536",
    "topK": 3
  }'
```

```json
{
  "indexName": "chunk-embedding-cosine-1536",
  "query": "ขั้นตอนการคืนสินค้าทำอย่างไร",
  "count": 1,
  "chunks": {
    "data": [
      {
        "position": 1,
        "knowledgeId": "...",
        "chunkId": "...",
        "chunkIndex": 0,
        "keywords": "...",
        "similarity": 0.82,
        "content": "...",
        "createdBy": "...",
        "updatedBy": "..."
      }
    ]
  }
}
```

ผลของ full-search มีรูปแบบเดียวกัน และเพิ่ม `textScore` (คะแนนดิบ) โดย `similarity` คือคะแนนหลังผ่าน sigmoid

### ตัวอย่าง: hybrid search แล้วตอบ

```bash
curl -X POST http://localhost:3000/api/hybrid-search-generate \
  -H "Content-Type: application/json" \
  -d '{
    "query": "ขั้นตอนการคืนสินค้าทำอย่างไร",
    "knowledgeIds": ["<knowledgeId>"],
    "indexName": "chunk-embedding-cosine-1536",
    "topK": 5,
    "weights": { "textWeight": 0.6, "vectorWeight": 0.4 },
    "searchConfig": { "rankScore": 60, "multiplier": 2 }
  }'
```

```json
{
  "resultMessage": "...",
  "temperature": 0.5,
  "tokens": {
    "queryTokens": 20,
    "inputTokens": 850,
    "outputTokens": 120,
    "usageTokens": 990
  }
}
```

`/api/hybrid-search` (ไม่ตอบ) คืน `query`, `count` และ `chunks.data` ซึ่งแต่ละรายการมี `position`, `knowledgeId`, `chunkId`, `chunkIndex`, `content`, `keywords`, `score`, `textScore`, `vectorScore`, `rawTextScore`, `rawVectorScore` และ `sigmoidScore`

จำนวน token เป็นค่าประมาณ: `inputTokens` นับจาก context รวมกับคำตอบ ไม่ได้นับ prompt ทั้งหมดที่ส่งจริง

### `/api/generate`

```json
{ "query": "คำถาม", "context": "ข้อความอ้างอิง" }
```

`query` จำเป็นต้องมี ส่วน `context` ไม่บังคับ โมเดลตอบโดยใช้ prompt เดียวกับ endpoint อื่น ถ้าไม่ส่ง `context` โมเดลจะบอกว่าไม่มีข้อมูลพอ

### ข้อผิดพลาด

เมื่อทำงานไม่สำเร็จจะได้ HTTP 500:

```json
{ "error": "An error occurred during search" }
```

`/api/generate` ใช้คำว่า `generation` แทน `search` รายละเอียดของข้อผิดพลาดดูที่ log ของเซิร์ฟเวอร์

### พฤติกรรมของคำตอบ

prompt อยู่ใน `src/routes/v1/api.ts` กำหนดให้โมเดล:

- ตอบจาก context และปรับใช้ข้อมูลที่ใกล้เคียงได้
- ตอบภาษาไทย เว้นแต่ผู้ใช้ขอภาษาอื่น
- จัดรูปแบบเป็น Markdown
- บอกว่าไม่ทราบและขอข้อมูลเพิ่ม เมื่อ context ไม่พอ
- รับรู้วันเวลาปัจจุบัน (เขตเวลา Asia/Bangkok)

## วิธีการค้นหา

### Vector search

แปลงคำถามเป็น embedding แล้วเทียบกับทุก chunk แบบ exact เอาเฉพาะคะแนนเกิน 0.6 เหมาะกับคำถามที่ใช้คำไม่ตรงกับเอกสาร

### Full-text search

ค้นคำในฟิลด์ `content` และ `keywords` ไม่รวม chunk ที่ถูกลบ แปลงคะแนนด้วย sigmoid เหมาะกับรหัสและชื่อเฉพาะ

### Hybrid search

ทำทั้งสองแบบแล้วรวมด้วย Reciprocal Rank Fusion แบบถ่วงน้ำหนัก ไม่รวม chunk ที่ถูกลบ

```
score = vectorWeight / (rank_vector + rankScore)
      + textWeight   / (rank_text   + rankScore)
```

อันดับเริ่มที่ 0 ถ้า chunk ไม่ติดฝั่งไหน ฝั่งนั้นได้ 0 คะแนน

## ข้อจำกัดและบั๊กที่ทราบ

- `/api/search` และ `/api/search-and-generate` ไม่กรอง chunk ที่ `deleted: true`
- แทบไม่มีการตรวจสอบ input ค่าที่ขาดหรือผิดรูปแบบจะได้ 500
- `npx tsc` ยังมี error ที่ `src/services/algorithm/cut.ts` (โค้ดทดลอง ไม่กระทบ `npm start`)
- ยังไม่มีชุดทดสอบอัตโนมัติ

## ความปลอดภัย

- **API ไม่มีการยืนยันตัวตน** ใครที่เข้าถึงพอร์ตได้ก็ค้นข้อมูลและใช้โควตา Azure OpenAI ได้ ห้ามเปิดสู่อินเทอร์เน็ตโดยตรง
- ห้าม commit ไฟล์ `.env`
- `src/services/algorithm/claude.ts` (โค้ดทดลอง Claude บน Bedrock) อ่าน key จาก `AWS_ACCESS_KEY_ID` และ `AWS_SECRET_ACCESS_KEY` ห้ามเขียน key ลงในโค้ด
