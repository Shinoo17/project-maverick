# 24 — Take off & Landing

[กลับ Master Plan](../../MASTER_PLAN.md) · พึ่ง [14](14-world.md), [22](22-environment-and-maps.md) · ร่าง 2026-12-13 · TL1–TL4 สร้างแล้ว 2026-12-13 (ยังไม่ commit)

MASTER_PLAN เดิมตัด takeoff/landing ออกจาก MVP เอกสารนี้ยกเลิกข้อนั้นสำหรับ free flight บน Sea & Islands

## การตัดสินใจของเจ้าของ (2026-12-13)

| # | เรื่อง | ตัดสิน |
|---|---|---|
| TL-D1 | แผนที่ | Sea & Islands ก่อน (รันเวย์ 2,800 × 60 m สูง 8 m แนว Z) Saltwind ทีหลัง |
| TL-D2 | ความรู้สึก | Arcade ใจดีแบบ AC7: ล้อลง + อยู่บนรันเวย์ + ไม่กระแทกแรงเกิน = ลงได้ พร้อมเส้นช่วยร่อน (กรอบ 3° ในอากาศ), mouse aim บิน flight path ไปที่จุดเล็งตอนกางล้อ และ ground effect cushion 10 m สุดท้าย |
| TL-D3 | ล้อ | กด G กาง/เก็บ มีคำเตือน GEAR บน HUD เมื่อต่ำ + ช้า + ล้อยังเก็บ ลงจอดล้อเก็บ = ตก |
| TL-D4 | ปุ่ม | G = ล้อ, aimLimit ย้ายจาก G ไป L (bindingsVersion 3 → 4 ย้ายเฉพาะคนที่ยังใช้ค่าเดิม) |
| TL-D6 | ล้อเก็บเอง | 2026-12-13: หลัง liftoff 2.5 s ล้อเก็บเอง (เมื่อล้อสูงเหนือลานบิน ≥ 8 m) กด G เองในช่วงนั้น = ยกเลิก แตะพื้นอีกครั้ง = ยกเลิก |
| TL-D7 | Saltwind | 2026-12-13: ลงจอดได้ที่ Saltwind ด้วย รันเวย์ 1,400 × 65 m แนว X (x −100..1300, z ±32.5) สูง 0 m; field = verge z ±236 + overrun 500 m ต่อปลาย (x −600..1800); เกิดบนรันเวย์ปลายตะวันตก x −40 หันตะวันออก (หัวไปทางหุบเขา) |
| TL-D5 | Flow | Free flight เพิ่มจุดเกิด "รันเวย์" ในแผง Spawn ลงจอดได้ทุกเมื่อ หยุดนิ่งแล้วบินขึ้นต่อได้ ยังไม่มีคะแนน |

## ขอบเขต

- เฉพาะ arcade core (ค่าเริ่มต้น) core อื่นไม่รู้จักล้อ ปุ่ม G ไม่มีผล
- เฉพาะแผนที่ที่ประกาศ `world.airfield` (ตอนนี้ Sea & Islands)
- Match และ bot ไม่ลงจอด bot ยังเกิดกลางอากาศ ล้อเก็บ

## ตัวเลข (เริ่มต้น ปรับได้ใน `src/game/arcadeCore/landing.ts`)

| ค่า | ตัวเลข | หมายเหตุ |
|---|---|---|
| Vr (เริ่มเงยหัว) | 70 m/s (252 km/h) | ต่ำกว่านี้ pitch บนพื้นไม่มีผล |
| Liftoff | 78 m/s (281 km/h) และหัวเงย ≥ 5° | ส่งต่อให้ FlightModel เป็นการบินปกติ |
| มุมเงยสูงสุดบนพื้น | 14° | tail strike ไม่จำลอง |
| Touchdown sink สูงสุด | 6 m/s | ใจดี (fighter จริง ~3 m/s) |
| Touchdown bank สูงสุด | 20° | |
| Touchdown pitch | −6° ถึง 16° | หัวทิ่มหรือเงยเกิน = ตก |
| Touchdown speed สูงสุด | 125 m/s (450 km/h) | |
| จุดแตะที่ยอม | กว้างรันเวย์ ±10 m, ตลอดลานบิน (แตะก่อน threshold บนลานได้) | |
| Ground effect cushion | ล้อต่ำกว่า 10 m เหนือลานบิน + ล้อกางล็อก: sink ลดเข้าหา 2 m/s | `CUSHION` |
| Approach mode (mouse) | ล้อกางล็อก ใกล้รันเวย์ 6 km ต่ำกว่า 600 m: จุดเล็งถูกยกขึ้นเท่ามุมระหว่างหัวกับ flight path ให้ flight path ไปที่จุดเล็ง | `approachAim` |
| เส้นช่วยร่อน | กรอบ 46 × 26 m ทุก 400 m บนเส้น 3° ถึงจุดแตะ 300 m จาก threshold ฝั่งที่ใกล้ | `render/glidePath.ts` |
| ความสูงศูนย์กลางเหนือพื้น บนล้อ / ท้อง | F-22 3.16 / 2.0 m, Su-57 2.91 / 1.5 m | วัดจากโมเดล flight scale |
| แรงต้านล้อในอากาศ | 6 m/s² × (v / 230)² | ~0.6 m/s² ตอน approach |
| เบรกล้อ (S) | 10 m/s² | |
| แรงต้านล้อ (ปล่อยคันเร่ง) | 0.8 m/s² | บนพื้นปล่อยคันเร่งแล้วค่อยๆ ช้าลง ไม่ hold speed แบบในอากาศ |
| Nosewheel steering | 35°/s ที่ ≤ 10 m/s ลดเหลือ 4°/s ที่ 80 m/s | จาก roll + yaw ของคำสั่ง |
| กาง/เก็บล้อ | 4 s | ลงจอดต้องกางสุด |
| GEAR warning | ล้อไม่กาง, ต่ำกว่า 150 m เหนือพื้นสนาม, ช้ากว่า 110 m/s, ใกล้สนาม 6 km | |

## สถาปัตยกรรม

- **State**: `AircraftState.landing` (ล้อ: สั่งกาง, ตำแหน่ง 0..1; บนพื้นหรือไม่) clone ใน snapshot และสร้างซ้ำจาก command ใน replay
- **Command**: action `{ type: 'gear' }` (toggle) `commandSchemaVersion` 4 → 5
- **พื้น**: `MapDefinition.world.airfield` = รันเวย์ (จุดแตะ) + ลานบิน flat (ขับได้) + ความสูง `AircraftState.airfield` คัดลอกตอนสร้างเครื่อง
- **Ground mode** (`arcadeCore/landing.ts`): บนพื้นไม่เรียก `FlightModel.step` ใช้ integrator ของตัวเอง: heading + pitch, roll = 0, ความเร็วตามหัว, thrust/AB/เบรก/airbrake, nosewheel steering. Liftoff เรียก `FlightModel.place` ให้ model บินต่อ
- **Touchdown**: หลัง FlightModel step แต่ละ substep ถ้าล้อแตะพื้นสนาม: ผ่านเกณฑ์ = ground mode, ไม่ผ่าน = `stopReason 'terrain'`
- **ชนพื้นเดิม**: `hitsIsland` ใน GameRuntime ข้ามส่วน terrain เมื่ออยู่เหนือลานบิน (ลานบินให้ landing ตัดสิน) แต่อาคารยังชน
- **Controls**: mouse aim ใช้ได้เหมือนเดิม: เล็งเหนือขอบฟ้า + W = บินขึ้นที่ Vr, เล็งซ้ายขวา = เลี้ยวล้อหน้า, S = เบรก
- **ภาพ**: F-22 เล่นคลิป `LandingGear_Deploy` ตามตำแหน่งล้อ (แบบ bayDoors), Su-57 สลับ `Gear_down`/`Gear_up` node ล้อไม่ถูก merge (`mergeStaticParts` moving list)
- **HUD**: flag `GEAR DN` / `GEAR TRN` ข้าง α/G, ป้ายเตือน `GEAR · กางล้อ (G)` (กะพริบ), ป้ายบอกวิธีบนพื้น, GND อ่านความสูงล้อเมื่อกางล้อ (0 บนรันเวย์), ไม่เตือน low altitude เมื่อกางล้อใกล้สนาม

## ลำดับงาน

1. TL1 sim: state, command, ground mode, touchdown/liftoff, runtime ชนพื้น, spawn รันเวย์ + tests
2. TL2 input + HUD: ปุ่ม G / migration L, คำเตือน, ป้ายสถานะ
3. TL3 ภาพ: ล้อ F-22/Su-57, ความสูงล้อจริงจากโมเดล, กล้องใกล้พื้น
4. TL4 แผง Spawn: ตัวเลือก "รันเวย์" เฉพาะแผนที่มี airfield

## Tests

- บินขึ้นจาก 0 m/s ด้วย W + AB ลอยก่อนสุดรันเวย์
- ลงจอด sink 3 m/s ล้อลง = ground mode, เบรกจนหยุดในรันเวย์
- ล้อเก็บ / sink 10 m/s / bank 40° = ตก
- Replay เดิมเล่นซ้ำได้ (deterministic)
- PSM tests และ suite เดิมผ่าน

## ยังไม่ทำ / ให้เจ้าของลอง

- ยังไม่ได้ลงจอดจริงด้วยมือใน browser (automation ทำ pointer lock ไม่ได้) ทดสอบด้วย sim tests ที่บินผ่าน FlightInput แทน (`tests/landingApproach.test.ts`)
- มุมกล้อง chase อยู่สูง มองไม่เห็นล้อ: ยังไม่มีมุมกล้องต่ำ/ข้างสำหรับดูล้อ
- เสียงล้อ/ยาง, ฝุ่นควันตอนแตะพื้น, ILS บน HUD, ล้อ bot

## Saltwind (TL-D7)

รันเวย์อยู่ระดับพื้น (0 m) ต่างจาก Sea & Islands (8 m) และวางแนว X แทนแนว Z สิ่งที่ต้องแก้:

- แนวรันเวย์ดูจากด้านยาวของ `runway` (`runwayAlongX`): `checkContact` เช็กขอบข้างตามแกนขวาง, `glidePath` วางกรอบตามแกนยาว
- พื้นทะเล y ≤ 3 m ใน `arcadeCore/step.ts` ไม่นับเหนือ field: Su-57 สูงบนล้อแค่ 2.91 m จะตายทันทีหลังขึ้นบินและแตะพื้นไม่ได้เลย
- ชนพื้นใน `GameRuntime` เหนือ field เช็กแค่สิ่งก่อสร้าง (`hitsRangeStructure`: hangar, tower, solar, turbine) แบบเดียวกับ `hitsBuilding` ของ Islands
- กรอบนำร่อนใช้ `rangeElevation` (ส่งเข้า `createGlidePath` จาก `FlightScene`) ฝั่งตะวันออกกรอบหยุดก่อนขอบหุบเขา
- ระยะวิ่งขึ้นวัดจาก sim: 120–400 m (afterburner / dry) รันเวย์ 1,400 m พอ

เทส: `tests/saltwindLanding.test.ts` ผ่าน `GameRuntime` ทั้ง F-22 และ Su-57
