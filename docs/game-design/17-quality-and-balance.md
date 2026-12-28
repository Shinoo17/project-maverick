# ตรวจงานและทดสอบการเล่น

[สารบัญ](../README.md) · [เตรียมไฟล์](13-assets.md) · [คำสั่งใน package.json](../../package.json)

รันจากรากโปรเจกต์ ชุดทดสอบบางส่วนเปิด GLB จริง จึงต้องมีไฟล์เครื่องบินและหินอันดามันครบ

| คำสั่ง | สิ่งที่ตรวจ |
|---|---|
| `npm test` | Vitest ทั้งชุด |
| `npm test -- tests/psmScreenStick.test.ts tests/psmWorldAimCamera.test.ts` | การบังคับ PSM กับกล้องระหว่างปล่อยปุ่ม |
| `npm run typecheck` | TypeScript ด้วย `tsc -b` |
| `npm run build` | เรียก test ผ่าน prebuild แล้วตรวจ TypeScript และสร้างเว็บกับหน้าพรีวิวใน dist |
| `npm run preview` | เปิดเว็บที่ build แล้ว |
| `npm run flight:bench` | รายงานการบินใน [benchmarks/flight](../../benchmarks/flight/) ตรวจ core ที่ใช้ก่อนเทียบกับ Arcade |

## ชุดทดสอบตามงาน

- เมนูและการบันทึกค่า — [gameShell](../../tests/gameShell.test.ts), [settings](../../tests/settings.test.ts), [hangar](../../tests/hangar.test.ts)
- การบิน — [arcadeCore](../../tests/arcadeCore.test.ts), [landingApproach](../../tests/landingApproach.test.ts), [course](../../tests/course.test.ts)
- การรบ — [match](../../tests/match.test.ts), [damage](../../tests/damage.test.ts), [missiles](../../tests/missiles.test.ts), [radarMissiles](../../tests/radarMissiles.test.ts), [datalink](../../tests/datalink.test.ts)
- แผนที่และน้ำ — [saltwind](../../tests/saltwind.test.ts), [alpineIsland](../../tests/alpineIsland.test.ts), [crimson](../../tests/crimson.test.ts), [alps](../../tests/alps.test.ts), [terrainMasking](../../tests/terrainMasking.test.ts), [water](../../tests/water.test.ts), [wind](../../tests/wind.test.ts), [weaponEnvironment](../../tests/weaponEnvironment.test.ts)

## ตรวจด้วยการเล่น

1. เปลี่ยนภาษาและเครื่องบินแล้วโหลดหน้าซ้ำ ลองเข้า Hangar และ Armament ตรวจโมเดลและปุ่มย้อนกลับ
2. ฝึกบินทั้งเมาส์และคีย์บอร์ด ลอง PSM ขณะเอียงปีก สลับกล้อง พักและกลับมาบิน ทดสอบขึ้นลงทั้งสามรันเวย์
3. เล่น TDM 1v1 แบบ Guns only และ 5v5 แบบ Full ตรวจการแยกฝ่าย การเกิดใหม่ คะแนนเมื่อจบ และ Rematch
4. เทียบภาพตอนโล่งกับตอนมีฝน คลื่น และการรบใกล้กล้อง จดแผนที่ ความละเอียด preset จำนวนลำ และเวลาเฟรม p95 เพื่อให้ทำซ้ำได้ เป้าทดลอง 60 FPS ที่ 1080p Medium เทียบกับเวลาเฟรม 16.7 มิลลิวินาที
