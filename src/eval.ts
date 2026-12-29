import assert from "assert";
import { ask } from "./routes/v1/api";
import { parseJson } from "./services/graph.build";
import { knowledgeId } from "./sample-data";
import { closeConnection, connectToDatabase } from "./services/connect.database";

// Retrieval and grounding check on the sample data. `find` must all appear in the retrieved text;
// `find: []` marks a question the data cannot answer, where the answer has to say so.
// `avoid` is an unrelated topic that must not show up in the answer.
const cases = [
  { q: "นอนกรนเกี่ยวอะไรกับความดัน", find: ["นอนกรนเสียงดัง", "หยุดหายใจขณะหลับเพิ่มความเสี่ยง"] },
  { q: "เป็นเบาหวานต้องตรวจอะไรบ้าง", find: ["ตรวจตาปีละ", "ตรวจเท้า"] },
  { q: "กินโซเดียมเยอะได้วันละเท่าไหร่ มีในอาหารอะไร", find: ["2,000", "บะหมี่กึ่งสำเร็จรูป"] },
  { q: "กินไอบูโพรเฟนบ่อยอันตรายไหม", find: ["ไตเสื่อม", "แผลในกระเพาะ"] },
  { q: "น้ำตาลในเลือดต่ำ มือสั่น ต้องทำยังไง", find: ["ดื่มน้ำหวาน"] },
  { q: "บำรุงกระดูกต้องกินอะไร", find: ["แคลเซียม"], avoid: "แผลในกระเพาะ" },
  { q: "อ้วนลงพุงลดยังไง", find: ["แอโรบิก"] },
  { q: "เจ็บกระดูก ปวดกระดูกอ่ะ ทำไงดี", find: [], avoid: "แผลในกระเพาะ" },
  { q: "ผมร่วงหนักมาก รักษายังไง", find: [], avoid: "นอนหลับ" },
  { q: "วิธีเปลี่ยนยางรถยนต์", find: [] },
  { q: "ฝุ่น PM2.5 ป้องกันยังไง", find: ["N95"] },
  { q: "ดื่มเหล้าบ่อยๆ มีผลเสียอะไร", find: ["ตับแข็ง"] },
  { q: "ดื่มเหล้าบ่อยๆ มีผลเสียอะไร", find: [], avoid: "เบาหวาน", mode: "global" as const },
];
type Case = { q: string; find: string[]; avoid?: string; mode?: "local" | "global" };
const saysUnknown = /ไม่มี|ไม่ได้ระบุ|ไม่ได้กล่าวถึง|ไม่ได้พูดถึง|ไม่ทราบ|ไม่พบ|ไม่เพียงพอ/;

async function main() {
  assert.deepStrictEqual(parseJson('{"points":[]}}'), { points: [] }); // stray brace seen from the model
  await connectToDatabase();
  let passed = 0;
  for (const { q, find, avoid, mode = "local" as const } of cases as Case[]) {
    const start = Date.now();
    const { reply, chunks, relations } = await ask(mode, q, [knowledgeId]);
    const text = [...chunks, ...relations].join("\n");
    const missing = find.filter((f) => !text.includes(f));
    const noise = avoid !== undefined && reply.includes(avoid);
    // The global case only checks that nothing is made up: its reports may or may not hold the fact.
    const ok =
      !noise &&
      (find.length
        ? !missing.length && !reply.includes("ข้อมูลที่มีไม่ได้กล่าวถึง")
        : mode === "global" || saysUnknown.test(reply));
    passed += Number(ok);
    console.log(`${ok ? "PASS" : "FAIL"} ${q} | chunks ${chunks.length}, relations ${relations.length}, ${Date.now() - start}ms`);
    if (missing.length) console.log("     missing:", missing.join(", "));
    if (noise) console.log("     unrelated:", avoid);
    if (!find.length) console.log("     answer:", reply.replace(/\s+/g, " ").slice(0, 160));
  }
  console.log(`${passed}/${cases.length} passed`);
  await closeConnection();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
