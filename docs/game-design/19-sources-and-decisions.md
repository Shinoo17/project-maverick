# 19 — Sources, Assumptions และ Decision Log

[กลับ Master Plan](../../MASTER_PLAN.md) · ตรวจแหล่งข้อมูลวันที่ 6 กันยายน 2026

## น้ำหนักของข้อมูล

1. คำขอผู้ใช้ปัจจุบันเป็นขอบเขตหลัก
2. Source code และไฟล์ที่มีจริงใน workspace ใช้บอกสถานะปัจจุบัน
3. เอกสารเก่าเป็นบริบท/เหตุผล ไม่ถือว่าคำว่า “user answered” ในไฟล์เก่าเป็นคำยืนยันใหม่ในบทสนทนานี้
4. แหล่งทางการใช้รองรับข้อเท็จจริงและ technical API; ค่าบาลานซ์กับ architecture ของเกมนี้เป็นข้อเสนอของแผน

## เอกสารและ source ภายในที่ใช้

- [package.json](../../example/F22/package.json): stack, scripts ที่ประกาศไว้
- [FlightAircraft.jsx](../../example/F22/src/features/flight/FlightAircraft.jsx), [flight-model/step.js](../../example/F22/src/features/flight/flight-model/step.js): ownership ปัจจุบัน, separate orientation/velocity และ fixed step
- [flightInput.js](../../example/F22/src/features/flight/flightInput.js), [keybindings.js](../../example/F22/src/features/flight/keybindings.js): bindings/power semantics และ W+S chord เดิม
- [ROADMAP.md ของตัวอย่าง](../../example/F22/ROADMAP.md): เหตุผลการแยก simulation/view และ death/reset
- [control-speed-system.md เดิม](../../design-system-claude/control-speed-system.md): แนวคิด target speed, energy และ combat envelope ใช้เป็นฐานเปรียบเทียบ ไม่รับทุกค่ามาตรง ๆ
- [desing-project-maverick.md](../../design-system-claude/desing-project-maverick.md) และ [d2.md](../../design-system-claude/d2.md): บันทึกแผนเก่าที่มีข้อเสนอเรื่อง repo/ภาษา/controls ต่างจากคำขอปัจจุบัน

การอ่านครั้งนี้เป็น targeted source inspection ไม่ใช่ audit ทุกบรรทัด และยังไม่ได้เปิดดู GLB ภายในหรือรันแอป/test suite

## แหล่งภายนอกที่อ่านได้

| แหล่ง | ใช้รองรับอะไร | ขอบเขต |
|---|---|---|
| [React useRef](https://react.dev/reference/react/useRef) | ref mutation ไม่กระตุ้น re-render | ไม่ได้แปลว่า UI ต้องอ่าน ref ระหว่าง render โดยไม่มี subscription |
| [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html) | GLB/glTF loading และ decoder integrations | ตรวจ API กับ dependency ที่ล็อกจริงตอน implement |
| [Three.js resource disposal](https://threejs.org/manual/en/how-to-dispose-of-objects.html) | geometry/material/texture lifecycle | แผน cache/reference ownership เป็นข้อเสนอของโปรเจกต์ |
| [MDN Pointer Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_Lock_API) | engagement gesture, lock/unlock lifecycle | browser support/fallback ต้องทดสอบบน browser เป้าหมาย |
| [Glenn Fiedler: Fix Your Timestep](https://gafferongames.com/post/fix_your_timestep/) | fixed-step, accumulator, catch-up budget | จำนวน Hz/tolerance ในแผนเป็นค่าที่เราเสนอ |
| [USAF F-22 fact sheet](https://www.af.mil/About-Us/Fact-Sheets/Display/Article/104506/f-22-raptor/) | ข้อมูลทั่วไป F-22 และ capability ที่เปิดเผย | ไม่ใช้เป็นตัวเลขบาลานซ์หรือจัดอันดับความเหนือกว่าจริง |
| [USAF Museum F-22](https://www.nationalmuseum.af.mil/Visit/Museum-Exhibits/Fact-Sheets/Display/Article/196040/lockheed-martin-f-22a-raptor/) | รายละเอียด F-22A และหัวฉีด thrust-vectoring สองมิติ | แยกประวัติเครื่องจัดแสดงจากข้อมูลรุ่นที่ใช้ในเกม |
| [NAVAIR F/A-18E/F Super Hornet](https://www.navair.navy.mil/product/FA-18EF-Super-Hornet) | บทบาท/ตระกูล Super Hornet | ข้อมูล E/F ร่วมกันต้องแยกรุ่นเมื่อลงรายละเอียด |

## แหล่งที่ยังตรวจได้ไม่ครบ

- [UAC Su-57](https://uacrussia.ru/en/aircraft/lineup/military/su-57/): พบจากผลค้นหาทางการ แต่เปิดหน้าเต็มครั้งนี้ timeout จึงใช้เป็น research lead เท่านั้น ยังไม่ใช้ยืนยัน engine variant, vectoring geometry หรือข้อเท็จจริงละเอียด
- [R3F Performance pitfalls](https://r3f.docs.pmnd.rs/advanced/pitfalls): เปิดหน้าไม่สำเร็จเนื่องจากขนาด response; ไม่ใช้เป็นหลักฐานอ้างว่าอ่านเนื้อหาครบ แผน state/loop อิง source เดิมและเอกสาร React/Three ที่อ่านได้

ไม่ใช้แหล่งความเห็นผู้เล่นเป็นหลักฐานสเปกเครื่องบิน และไม่อ้างค่ากลไก Battlefield 6 ที่ยังไม่ได้ตรวจ แผนนี้กำหนด flight feel ของเกมเราเอง

## Decisions ที่แผนนี้เสนอให้ใช้

| ID | เรื่อง | ข้อเสนอและเหตุผล | เจ้าของ |
|---|---|---|---|
| D01 | โครงโค้ด | TypeScript + feature/core separation ในแอปเดียวก่อน; ไม่เริ่มด้วยหลาย packages | 01 |
| D02 | W/S | target speed จริง; ลบ semantics throttle/power และ W+S extreme chord เดิม | 02/03 |
| D03 | ปล่อย W/S | target หยุดปรับทันที; actual ยังมี inertia เพื่อลด overshoot ของคำสั่ง | 03 |
| D04 | Speed | world m/s ถูกบีบ; HUD multiplier เดียวพร้อม label Arcade | 03 |
| D05 | Mouse | 2026-10-21: Mouse aim (instructor บินพาหัวเครื่องไปที่จุดเล็ง) เป็น default ตามที่เจ้าของเลือก; relative/positional stick ยังเลือกได้ใน Settings ภาพ PSM ต้องเป็น Phase 7 shot เดิมทุกเฟรม | 02 |
| D06 | Maneuver | High-G กับ PSM แยก intent; PSM release/recovery/budget ชัดเจน | 04 |
| D07 | กล้อง | view และ roll mode แยก; Horizon default สำหรับมือใหม่ | 11 |
| D08 | Aircraft identity | F/A-18E ระบุรุ่นชัด; ข้อได้เปรียบ gameplay ไม่อ้างเป็นอันดับจริง | 05 |
| D09 | Combat | gun duel ก่อน IR missile; radar missile รอ support/counterplay | 07 |
| D10 | Offline | ไม่มี server ระหว่างเล่น; cold-offline cache เป็นงานเพิ่มเติม | 09 |
| D11 | Multiplayer | หลัง P6; authoritative 1v1 ก่อน; ไม่รับประกัน 16 คนล่วงหน้า | 16 |
| D12 | Migration | เก็บ example เป็น reference; ย้ายทีละ seam ไม่สั่ง rewrite ทุกอย่างจากบันทึกเก่า | 18 |

สถานะทุก decision คือ **proposed baseline สำหรับ implementation/playtest** ผู้ใช้ยังไม่ได้ยืนยันรายละเอียดทุกข้อ การเริ่มทำตามแผนในอนาคตควรคงบันทึกว่าเปลี่ยนอะไรเพราะผลทดสอบ ไม่ทำให้ข้อเสนอเหล่านี้กลายเป็น “ความต้องการผู้ใช้เดิม” โดยไม่มีหลักฐาน

## รูปแบบบันทึกเมื่อมีการเปลี่ยน

```text
Decision ID / วันที่ / ผู้แก้
ปัญหาที่พบและ scenario/build ที่ใช้วัด
กฎเดิม → กฎใหม่
เหตุผลและ tradeoff
ไฟล์ specification / profile / tests ที่เปลี่ยน
ผลตรวจและสิ่งที่ยังต้อง playtest
```

เมื่อเปลี่ยนกฎแก้เอกสารเจ้าของเรื่องก่อน แล้วอัปเดต Master เฉพาะเมื่อ scope/dependency/gate เปลี่ยน ไม่คัดลอกตาราง controls หรือ tuning ไปทุกไฟล์จนมีหลาย source of truth

## D13 / 7 กันยายน 2026 / P2 manual PSM

ผู้ใช้แก้ brief ให้ผู้เล่นกำหนดท่าเอง จึงเลิก tap-to-Cobra prototype และใช้ hold C + steer ใน speed envelope ไม่มี auto-brake/auto-pitch/auto-nose-recovery; Cobra, pitch-led 180° และ yaw-led 180° เกิดจาก axis commands ต่างกันผ่าน core เดียวกัน Recovery รักษาหัวที่ผู้เล่นเลือกและใช้ bounded force ทำให้ velocity ตามหัว มีต้นทุนพลังงาน/budget/cooldown ผลทดสอบอยู่ [P2 ผลส่งมอบ](../phase-2-playground.md) และ `tests/maneuvers.test.ts`

เลือก C hold เป็น modifier ที่ไม่ชนปุ่มระบบ; X/S ชะลอเข้าโซนและ W เร่งออกแยกกัน เพื่อไม่ต้องจำ chord Airbrake+W ที่ขัดคำสั่งกัน ไม่เพิ่ม Alt/Command shortcut หรือ rebinding ในรอบนี้

ลิงก์อ้างอิงที่ผู้ใช้ให้: [คลิป 1](https://www.youtube.com/shorts/q0Tuyx5WwA8), [คลิป 2](https://www.youtube.com/shorts/Yw5KgrmmnPo), [คลิป 3](https://www.youtube.com/watch?v=T2FeMftBUYc) เครื่องมือ web fetch เปิดไม่สำเร็จ จึงใช้แนวทางเกมที่ผู้ใช้ระบุเป็น brief และไม่อ้างรายละเอียดที่มองไม่เห็นจากคลิป

## D14 / 27 กันยายน 2026 / Game shell ตาม Design example

ผู้ใช้ขอให้ปรับเกมให้เป็นเกมมากขึ้น และให้แผนตรงกับ [example/Design.html](../../example/Design.html) ซึ่งมี 6 หน้าจอ: Home, Select Mode, Hangar, Hangar Armament, Campaign Map และ PVE Setup

- กฎเดิม: `#/` คือ Hangar ที่มี control rail 320px, แท็บ systems/flight/weapons และปุ่มเริ่มบินใน rail; สีเลือกเป็น sand; release แรกมีแค่ Dogfight vs Bots
- กฎใหม่: Home เป็นหน้าแรก ทุกหน้าเมนูเป็น overlay บน 3D scene เดียว ไม่มี panel; เริ่มเกมจาก Home หรือหน้า setup; โหมดหลักคือ Campaign และ PVE; สไตล์ภาพตาม DESIGN.md ฉบับใหม่ (cyan selection, Barlow)
- เพิ่ม phase P3b (game shell), P5b (PVE objective modes), P5c (Campaign) โดยไม่เปลี่ยนเลข P0–P7 เดิม เพราะเอกสาร phase, โค้ด และภาพอ้างอิง (`BUILD P3`, `VALUES PENDING P5 TUNING`) อ้างเลขเดิมอยู่ Offline release (P6) ต้องรวมงานเหล่านี้
- เจ้าของรายละเอียด: [20](20-game-shell.md) หน้าจอและการนำทาง, [21](21-campaign.md) Campaign, [09](09-offline.md) กติกา PVE, [06](06-hangar.md) Hangar/Armament
- เลข phase ของ Master (P0–P7, P3b, P5b, P5c) แยกจาก Phase ของงาน PSM เดิม (เอกสารลบแล้ว 2026-11-16 ดูใน git history)

## D15 / 27 กันยายน 2026 / PVE เป็นโหมดทีมสามแบบ

ผู้ใช้กำหนดให้ PVE มี Team Deathmatch, Control Point และชิงธง แทน 1v1/FFA ในภาพ PVE Setup

- TDM ขนาด 1v1 ทำหน้าที่เป็น gun duel ของ P4 จึงไม่เก็บโหมด Duel/FFA แยก; ลำดับ gun ก่อน IR (D09) ไม่เปลี่ยน
- ขนาดทีมเริ่มที่ 2v2 (4 ลำตาม budget เดิม) เป้า 4v4 หลัง benchmark
- Friendly fire ปิด และมี IFF ใน PVE/Campaign (07)
- ค่าจุดยึด/ฐานธงเป็นค่าทดลอง รัศมีจุดยึดอิงรัศมีเลี้ยวที่ cruise (09)
- ข้อเสนอที่ต่างจากภาพ: เพิ่ม Training เป็นรายการรองใน Select Mode (ภาพมีแค่ Campaign/PVE) เพราะ Definition of Done ยังต้องฝึกบินได้โดยไม่เข้า match; เพิ่มปุ่ม Settings บน Home เพราะภาพไม่มีทางเข้า Settings; ผู้ถือธงใช้ PSM ไม่ได้ **ทั้งสามข้อรอผู้ใช้ยืนยัน**

## D16 / 27 กันยายน 2026 / คำถามเปิดของ Campaign

- **วิธีโจมตีเป้าภาคพื้น (รอผู้ใช้ตัดสิน):** mission M02, M03, M05 ต้องทำลายเรดาร์ ฐาน หรือเครื่องที่จอดอยู่ แต่อาวุธที่มีเป็นอาวุธอากาศสู่อากาศทั้งหมด ตัวเลือก: ปืนอย่างเดียว, ให้ IR missile lock เป้าภาคพื้นบางชนิด หรือเพิ่มอาวุธโจมตีภาคพื้นเป็น content ใหม่ ก่อนตัดสิน mission เหล่านี้เป็น PLANNED
- ผู้เล่นไม่มี respawn ใน mission ถูกยิงตกคือ failed แล้ว retry (ข้อเสนอ)
- Campaign ไม่ปลดล็อกเครื่องบินหรือมี economy ตามขอบเขตเดิมใน Master
- Settings ยังไม่มีภาพอ้างอิง ต้องออกแบบก่อน implement หน้าจอ

## D17 / 27 กันยายน 2026 / เพิ่ม Priority Target และ Flyover

ผู้ใช้เพิ่มสองโหมด PVE รวมเป็นห้าโหมด กติกาเต็มอยู่ใน [09](09-offline.md)

- **Priority Target** (แนวชิงมงกุฎ) ตามที่ผู้ใช้กำหนด: ถือมงกุฎได้ 1 แต้มต่อวินาที, ถึง score limit ชนะ, หมดเวลาแต้มมากกว่าชนะ, เสมอต่อเวลา 2 นาที, ถือได้ไม่เกิน 30 s แล้ว reset, ผู้ถือตายมงกุฎตกค้าง 20 s แล้ว reset
- **Flyover** ตามที่ผู้ใช้กำหนด: 3 จุดใน map, บินผ่านก็ยึดได้, ทีมที่ยึดได้มากกว่าได้แต้มต่อเนื่อง, ไม่ต้องเฝ้าพื้นที่ ชื่อ “Flyover” และ id `flyover` เป็นชื่อที่แผนตั้งให้ เปลี่ยนได้
- ข้อเสนอที่แผนเติม **รอผู้ใช้ยืนยัน**:
  - ต่อเวลาแล้วยังเสมอเป็น draw ไม่ต่อซ้ำ
  - หลัง reset 30 s มงกุฎเกิดที่จุดอื่น และผู้ถือล่าสุดเก็บซ้ำไม่ได้ 10 s
  - มงกุฎที่ตกต่ำกว่า 150 m เหนือพื้นถูกยกขึ้นให้เก็บได้ปลอดภัย
  - แต้มคิดจากเวลาถือรวมของทีม เศษวินาทีไม่หาย
  - Flyover: จุดที่เพิ่งถูกยึดล็อก 5 s, ถือครบ 3 จุดได้ 2 แต้มต่อวินาที, เข้าจุดพร้อมกันเจ้าของไม่เปลี่ยน
  - ค่าเริ่มต้น: Priority Target 8 นาที/100 แต้ม, Flyover 10 นาที/300 แต้ม, รัศมีเก็บมงกุฎ 200 m, รัศมีจุด Flyover 300 m

## D18 / 20 ตุลาคม 2026 / Environment & Maps (Track E)

ผู้ใช้ขอแผนสามระบบ: สภาพอากาศ, แสงที่เกิด lens flare แบบ ghost และ halo เมื่อเงยมองพระอาทิตย์, และแผนที่หลายแบบ (terrain ปกติ, ทะเล, ภูเขา) ผู้ใช้กำหนดเพิ่มว่าแสงเงาและสภาพอากาศต้องใช้ได้กับทุกแผนที่ แผนเต็มอยู่ใน [22](22-environment-and-maps.md)

- กฎเดิม: ท้องฟ้า ทิศพระอาทิตย์ หมอก และเมฆเป็นค่าคงที่ของสนามฝึก (`TrainingRange.tsx`, `range/shaders.ts`); พื้นราบ `y <= 3` อยู่ใน `stepFlight`; 14 เลื่อน weather ไว้หลัง MVP
- ข้อเสนอใหม่: แยก Map ("ที่ไหน") กับ Environment ("เมื่อไหร่และอย่างไร") รวมกันที่ `resolveEnvironment` จุดเดียว; ทุก renderer อ่าน uniform ชุดเดียว; collision ย้ายไป `src/game/world`; เพิ่ม track E0–E9 แยกเลขจาก Master P และ PSM Phase
- Weather ใน E1–E8 เป็น visual อย่างเดียว ไม่เปลี่ยน LOS หรือ flight forces ตามกฎของ 14; E9 (ผลต่อ gameplay) ทำเมื่อผู้ใช้อนุมัติเท่านั้น
- **รอผู้ใช้ตัดสิน:**
  1. Track E แทรกตรงไหนเทียบกับ P4 damage/death ที่ค้างอยู่
  2. เวลาของวันมีแค่ dawn/noon/dusk หรือไม่ (กลางคืนแยก phase)
  3. Weather มีผลต่อ gameplay หรือไม่ (E9)
  4. สไตล์ flare: subtle สมจริง หรือ cinematic แบบ Ace Combat 7
  5. Terrain data: procedural seeded ตอนโหลด (ข้อเสนอ) หรือ bake binary ผ่าน LFS
  6. แดดบังตามีผลต่อบอทหรือไม่
  7. หยดน้ำบนเลนส์ตอนฝนตก

## D19 / 21 ตุลาคม 2026 / Vapor ขับด้วยแบบจำลองฟิสิกส์ (vapor overhaul)

ผู้ใช้ขอปรับ vapor ตาม [แผน vapor overhaul](../vapor-overhaul-plan.md) ทำ Phase 0–2 และ vapor cone (Phase 5) แล้ว รายละเอียดและผล audit อยู่ในแผนนั้น

- กฎเดิม: `vaporActivation` เปิด effect เดียวจาก speed × (AoA, G) × ความชื้น; `ambientHumidity(altitude)` ลดความชื้นตามความสูง; release fade 0.45 s
- ข้อเสนอใหม่: แยก 4 effect (LEX vortex, wing fog, wingtip core, vapor cone) แต่ละตัวมีความเข้มของตัวเองจาก ΔT เทียบ dew-point depression D (`src/render/vapor/atmosphere.ts`, `vaporModel.ts`); ความเร็วใช้แค่ตัดตอนอากาศเกือบนิ่ง; release fade 0.12 s
- **Refactor ไม่ rewrite:** effect ใหม่เป็น density field ใน ray march ของ `CondensationVolume` เดิม ไม่ใช่ tube mesh + `NormalBlending` ตามที่แผนเขียน เพราะ pass เดิมเป็นเจ้าของ MSAA resolve, depth และ exhaust อยู่แล้ว (doc 22 วางแผนต่อยอดจาก pass นี้)
- **Mach อ่านจากความเร็ว HUD (arcade):** ความเร็ว simulation สูงสุดราว 259 m/s (M 0.76) ไม่ถึงช่วง vapor cone; ใช้ scale เดียวกับ HUD afterburner top 1,400 km/h ≈ M 1.1
- **ต่างจากตัวเลขในแผน:** RH ลดลงครึ่งหนึ่งจากพื้นถึง 7 km แทน `Td(h) = Td0 − 2·h_km` (สูตรในแผนทำให้อากาศอิ่มตัวที่ราว 700 m); W ใช้ราก √(e_sat(Td)/e_sat(25 °C)) แทน clamp ขั้นต่ำ 0.15 (ขั้นต่ำทำให้ยังเห็น vapor ที่ 10 km); `K_wing` 1.5 แทน 2.5 (2.5 ทำให้เห็นหมอกที่ 1 G); local Mach gain 0.12 แทน 0.2 (0.2 ทำให้เกิด cone ทุกครั้งที่บินเต็ม cruise top speed M 0.87)
- **AoA ของ LEX มาจากแรงยก:** flight model ดึง 12 G ที่ α จริงราว 4° จึงใช้ α ที่ `q·CL = n·W/S` ต้องการ (หรือ α จริงถ้ามากกว่า) ไม่งั้น LEX ไม่ขึ้นในเกมเลย
- อากาศของ flat-range: 26 °C, RH 82% (D ≈ 3.3 K) เป็นค่าเดียวจนกว่า Environment ของ doc 22 จะมี; Environment ควรเพิ่มอุณหภูมิผิวพื้น (`temperatureC`) ข้าง `humidity`
- ยังไม่ทำ: vapor ของบอท/ลำอื่น (`CondensationVolume` วาดได้ลำเดียว), lighting แบบ Henyey-Greenstein, LOD, วัด GPU time (Phase 6) และจูนเทียบภาพอ้างอิง (Phase 7)

## D20 / 23 ตุลาคม 2026 / ไอพ่นสไตล์ GAME · SIM FX และ heat haze

ผู้ใช้เลือก Exhaust Style **GAME** + palette **SIM FX** จาก `example/su57-exhaust-demo.html` เป็น profile พื้นฐานของทุกเครื่อง และขอ component ที่ปรับค่าได้ภายหลัง พร้อม heat haze

- **Mesh ไม่ใช่ ray march (ต่างจาก D19):** เปลวเป็น shell หลายชั้น (glow, cone, core, sheath) + shock cells + ภายในท่อ (`interior`) + halo/hotspot ตาม demo ใน `src/render/exhaust/JetExhaust.ts` เพราะ (1) ได้หน้าตาตรงกับที่ผู้ใช้เลือกใน demo (2) ติดกับลำใดก็ได้ ไม่จำกัดลำเดียวแบบ `CondensationVolume` (3) ตาม nozzle/TVC เองเพราะอยู่ใน frame ของ nozzle
- **ค่าทั้งหมดเป็น data:** `ExhaustStyle` ใน `src/render/exhaust/style.ts`; `SIM_FX` คือค่าเริ่มต้น, `exhaustStyleOverrides` สำหรับจูนรายลำ, `resolveExhaustStyle(id, override)` merge + clamp; geometry ของ nozzle ยังอยู่ใน `profile.ts`
- **Ray march เดิมเหลือแค่โพรง nozzle ร้อน:** plume เดิมปิดด้วย `exhaustPlume` (เปิดคืนได้ด้วย `volumePlume: true`); โพรงคุมด้วย `volumeCavity` ค่าเริ่มต้น 0 มีแค่ Su-57 ที่เปิด (วงแหวน throat สีฟ้า) เพราะบน F-22 มันเป็นก้อนวงรีส้มซ้อนกับแสงในท่อ
- **แสงในท่อ = interior mapping (แก้อาการ "หลอดไฟหลัง flap" ของ F-22):** เดิมมีแสง 3 ชั้นซ้อนในช่องเดียว (โพรง ray march + disc วงกลม + ปลายเปลวมองตรง) เป็นสาเหตุหลักของก้อนส้มอิ่ม ตอนนี้เหลือแหล่งเดียว: plane ที่ปากท่อซึ่ง shader ยิง view ray เข้าไปในท่อเสมือน (กล่องหรือทรงกระบอก ลึก `interior.depth` แคบลงเหลือ `taper`; ท่อเสมือนใหญ่กว่าปากท่อ `oversize` 1.3 ให้ขอบและมุมของมันตกนอกช่อง ส่วน plane เองต้องเท่าปากท่อเพราะพื้นและผนังท่อของโมเดล F-22 อยู่หลังระนาบปากท่อ ถ้า plane ใหญ่กว่าจะทับมัน; ผนังกับก้นท่อใช้ shading ชุดเดียวกันจึงไม่มีเส้นมุมกล่อง) เห็นผนังไล่จากมืดที่ปากเป็นส้มด้านใน และ flameholder + แกนร้อนที่ก้นท่อ ขยับตามมุมกล้อง ความลึกเป็นแค่ภาพใน shader การบังยังมาจากผนังและ flap ของโมเดล; ส่วนของเปลวที่อยู่ในท่อลดแสงมองตรงตาม `insideAxial` แล้วไล่กลับเต็มที่ก่อนถึงปากท่อ; halo/hotspot อยู่ในปากท่อ (`halo.depth`) ให้โมเดลตัดขอบ และขนาดตามพื้นที่ปากท่อแทนด้านที่กว้างสุด
- **Heat haze:** volume ของแต่ละ nozzle อยู่ใน scene แยกของ component, `HeatHazePass` วาดเป็น UV offset ครึ่งความละเอียด (half float) หลัง opaque pass แล้ว composite ของ `CondensationVolume` หักเหภาพด้วย offset นั้น; เปิดเฉพาะ Exhaust = High; ไม่มี `EXT_color_buffer_float` = ปิด
- **ต่างจาก demo:** ไม่มี bloom pass (demo ใช้ UnrealBloom 0.6) จึงจางกว่าเล็กน้อย; ไม่ทำ CPU spark particles และ point light; ขนาดทั้งหมดสเกลจากรัศมี nozzle ของ demo 0.585 m (F-22 รากเปลวแบน แล้วกลมขึ้นท้าย)

## D21 / 29 พฤศจิกายน 2026 / Match loop (doc 23)

ผู้ใช้เลือก match loop เป็นงานถัดไป และตอบคำถาม 4 ข้อของ [23](23-match-loop.md)

- **Id คงที่ต่อ slot (ต่างจาก 09):** 09 ให้สร้าง id ใหม่ทุก life ใน match แต่ละ slot ใช้ `aircraft-<n>` ตลอด match และนับ life ใน `MatchState.pilots[id].life` เพราะ `'aircraft-1'` hardcode ใน 9 ไฟล์ ตอนเกิดใหม่ runtime ล้าง missile, target และ bot contact ที่ชี้ slot นั้น (missile ล้างตัวเองอยู่แล้วเมื่อเป้าตาย)
- **Respawn:** ตัดไปเครื่องใหม่ 3 s หลังตาย ซากยังตกต่อเป็นภาพ; เกิดใหม่อัตโนมัติ
- **อาวุธ (แทน "1v1 guns-only" ของ 09):** เลือกใน PVE Setup ระหว่าง Guns only กับอาวุธเต็ม ทุกลำใช้ชุดเดียวกัน
- **Score limit:** เลือกใน PVE Setup 3 / 5 / 10 kills ต่อนักบิน (× teamSize) ค่าเริ่มต้น 10
- **หลังจบ match ไม่มี damage:** กระสุนและ missile ที่ยังบินอยู่ไม่ทำ damage เพื่อให้ช่วงดูผลไม่มีใครตาย
