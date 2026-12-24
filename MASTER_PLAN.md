# Project Maverick — Master Plan

[คู่มือระบบปัจจุบัน](docs/README.md) · [วิธีเปิดเกม](README.md) · [แนวทางหน้าจอ](DESIGN.md)

**สถานะ 24 ธันวาคม 2026** เล่น Training และ PVE Team Deathmatch กับบอท 1v1–5v5 ได้ด้วย F-22 และ Su-57 ส่วน Campaign ยังเป็นหน้าดูภารกิจ เป้าหมายด้านล่างรวมงานที่ยังไม่ได้เปิดให้เล่น

## 1. เกมที่เราจะสร้าง

เกมเครื่องบินรบ **Arcade dogfight บน Desktop browser** ที่ใช้เมาส์และคีย์บอร์ด เรียนรู้การบินพื้นฐานได้เร็ว แต่มีพื้นที่ให้ฝึกการรักษาความเร็ว เลี้ยวหลอก ยิงปืน และใช้ maneuver ผู้เล่นเริ่มที่หน้า Home ซึ่งมีเครื่องบินลำที่เลือกเต็มจอ เลือกเครื่องจากโรงเก็บที่ดูโมเดล `.glb` อาวุธ ประวัติ และสมรรถนะในเกมได้ แล้วเลือกเล่น **Campaign** (ภารกิจต่อเนื่องบนแผนที่พื้นที่รบ ปลดล็อกทีละขั้น) หรือ **PVE** กับบอทเป็นทีมในห้าโหมด: Team Deathmatch, Control Point, ชิงธง, Priority Target (ชิงมงกุฎ) และ Flyover (บินผ่านยึดจุด) ส่วน Training/Playground ยังเปิดฝึกได้ตลอด Multiplayer ทำหลัง Offline เล่นสนุกและระบบนิ่งแล้ว

ใช้ความคล่องตัวและความเข้าถึงง่ายของเกมแนว Battlefield เป็นแรงบันดาลใจ ไม่ถือว่าแผนนี้อธิบายกลไกภายในของ Battlefield 6 และไม่พยายามจำลองเครื่องจริงทุกระบบ

หลักสำคัญ:

1. **ยิงกันได้จริง:** บีบช่วงความเร็วในการเคลื่อนที่ให้ระยะยิงปืนมีเวลาเล็ง ใช้เสียง กล้อง และ VFX เสริมความเร็ว
2. **บังคับง่าย แต่มีต้นทุน:** W/S ใช้เร่งและลดความเร็ว ส่วน High-G และ Cobra แลกความเร็วกับโอกาสยิง
3. **แต่ละลำมีเหตุผลให้เลือก:** ไม่มีลำใดเก่งที่สุดทุกด้าน ความรู้จริงแยกจากค่าบาลานซ์ชัดเจน
4. **ระบบเดียวใช้ได้หลายโหมด:** ผู้เล่นและบอทส่งคำสั่งรูปแบบเดียวกัน; UI และโมเดลอ่านผลจาก simulation
5. **โค้ดตรงไปตรงมา:** TypeScript แบบไม่เล่นท่ายาก ฟังก์ชันกับข้อมูล แยกตามหน้าที่ ไม่เริ่มด้วย framework เกมที่สร้างเอง

## 2. ขอบเขตและสมมติฐานที่ใช้วางแผน

| เรื่อง | ข้อเสนอเริ่มต้น |
|---|---|
| เทคโนโลยี | React + TypeScript + Vite + Three.js ผ่าน React Three Fiber ซึ่งตัวอย่างใช้อยู่แล้ว |
| เครื่องบิน | F-22 เป็นลำทดลองแรก; เป้าหมาย Offline release มี F-22, Su-57, F/A-18E Super Hornet |
| คำว่า F18 | เลือก F/A-18E เป็น baseline ที่ชัดเจน ไม่ปนกับ F/A-18C หรือ F/A-18F |
| ภาษา | ไทย `th` และอังกฤษ `en` ตั้งแต่ foundation |
| อุปกรณ์ | Mouse + Keyboard และ Keyboard-only; gamepad/mobile เลื่อนออกไป |
| การเริ่มบิน | แมตช์เกิดกลางอากาศ ส่วน Training แบบ Arcade เลือกเริ่มบนรันเวย์และลงจอดได้ในสนามที่รองรับ |
| Offline | จำลองในเบราว์เซอร์หลังโหลดไฟล์ครบ การเปิดใหม่โดยไม่มีเครือข่ายยังต้องมีระบบแคช |
| Multiplayer | วางไว้หลัง Offline เริ่มพิสูจน์ 1v1 ก่อนเพิ่มจำนวนผู้เล่น |
| โหมด | เป้าหมายมี Campaign, Training และ PVE ห้าโหมด ปัจจุบัน PVE เปิดให้เล่นเฉพาะ Team Deathmatch |
| ขนาดทีม PVE | 1v1 ถึง 5v5 ทีมผู้เล่นเติมด้วยบอท |
| โลก | Saltwind Range, Sea & Islands และ Crimson Canyon ใช้ฝึกบินและเล่น TDM ได้ Mountains เป็นฉากทดสอบ |
| การปลดล็อก | เลือกทุกเครื่องที่พร้อมเล่นได้เลย Campaign ใช้เงื่อนไขภารกิจก่อนหน้า |
| หน้าจอ | ดู [DESIGN.md](DESIGN.md) และ [การนำทาง](docs/game-design/20-game-shell.md) |

## 3. เอกสารที่ใช้งาน

[สารบัญเอกสาร](docs/README.md) แยกตามงานของผู้เล่นและผู้พัฒนา เมื่อเปลี่ยนปุ่มให้แก้ [คู่มือการบิน](docs/flight-control-port.md) ตามค่าเริ่มต้นในเกม เมื่อเปลี่ยนกติกาให้ตรวจ [PVE](docs/game-design/09-offline.md) และ [วงจรแมตช์](docs/game-design/23-match-loop.md) ด้วย

## 4. ภาพรวมระบบปัจจุบัน

```mermaid
flowchart TD
  HOME[Home] --> H[Hangar / Armament]
  HOME --> MODE[Select Mode]
  MODE --> CM[Campaign Map]
  MODE --> PV[PVE Setup]
  MODE --> TR[Training]
  H -.->|aircraftId| C[Session config]
  PV -->|Team Deathmatch| C
  TR --> C
  I[Keyboard / Mouse] --> CMD[PilotCommand]
  B[Bot pilot] --> CMD
  CMD --> SIM[GameRuntime]
  C --> SIM
  SIM --> S[State และ Events]
  S --> V[Three.js / VFX]
  S --> U[HUD / Results]
  S --> A[Audio]
```

[GameRuntime](docs/game-design/01-architecture.md) เป็นผู้เดินเวลาต่อ session ตัดสินการยิงโดนและการเกิดใหม่ ภาพและเสียงอ่านผลจากสถานะและเหตุการณ์

## 5. Roadmap และจุดตัดสินใจ

| ช่วง | สถานะและขอบเขต |
|---|---|
| P0–P2 | มี runtime เกม ระบบบิน และ [Playground](docs/game-design/10-playground.md) พร้อมเครื่องมือทดสอบ |
| P3–P3b | มี [Hangar และ Armament](docs/game-design/06-hangar.md) เมนูหลัก การตั้งค่า และหน้าตั้งแมตช์ |
| P4–P5 | ใช้ปืน มิสไซล์ IR และเรดาร์ อุปกรณ์ลวง และ [บอท](docs/game-design/08-bots.md) ใน TDM ได้ |
| Environment & Maps | มี [แผนที่และสภาพอากาศ](docs/game-design/22-environment-and-maps.md) และ [ระบบขึ้นลง](docs/game-design/24-takeoff-landing.md) อยู่ในเกมแล้ว |
| P5b | โหมดเป้าหมายที่ยังไม่เปิดเล่น ได้แก่ Control Point, ชิงธง, Priority Target และ Flyover ต้องมีกติกา HUD และบอทสำหรับแต่ละโหมด |
| P5c | [Campaign](docs/game-design/21-campaign.md) ต้องมีระบบเริ่มและจบภารกิจ บันทึกผล แผนที่ เป้าภาคพื้น และเครื่องเติมน้ำมัน รอตัดสินวิธีโจมตีภาคพื้น (D16) |
| P6 | เป้าหมาย Offline release ตามหัวข้อ 6 ตรวจด้วย [ชุดทดสอบและการเล่นจริง](docs/game-design/17-quality-and-balance.md) |
| P7 | หลัง P6 จึงทดลองห้องส่วนตัว 1v1 ให้เซิร์ฟเวอร์ตัดสินการยิงโดนและคะแนน ตรวจ latency และความเข้ากันได้ของเวอร์ชันก่อนขยายเป็น 2v2 |

## 6. Definition of Done ระดับเกม

- เริ่มจาก Home เลือกโหมด เข้าโรงเก็บ เลือกหนึ่งในสามลำ อ่านประวัติ/stat bars/รายละเอียดเชิงลึก ดูอาวุธในหน้า Armament แล้วเริ่มเล่นได้
- PVE เล่นได้ครบห้าโหมด (Team Deathmatch, Control Point, ชิงธง, Priority Target, Flyover) กับ ally/enemy bots
- Campaign operation แรกเล่นตามลำดับ requires และบันทึก progress ได้
- Settings ปรับกราฟิกและมุมกล้องได้ โดย preset กราฟิกลดต้นทุนจริงและกล้องไม่เปลี่ยนผลบิน
- การเร่งและลดความเร็วด้วย W/S ให้ผลสม่ำเสมอเมื่อ FPS เปลี่ยน
- มีทั้ง normal turn, Airbrake, High-G และ Cobra สำหรับลำที่รองรับ พร้อมวิธี recover
- ยิงปืนและ missile กับบอทได้ มี damage, death, respawn, score และจบ match
- Playground ฝึกได้โดยไม่บังคับให้เข้า match; pause/reset/retry ทำงานครบ
- กล้องล็อคขอบฟ้าและหมุนตามเครื่องไม่เปลี่ยนสมรรถนะหรือคำสั่งบิน
- ไทย/อังกฤษครอบคลุมเส้นทางหลัก การตั้งค่า บทสอน ข้อผิดพลาด และผลการเล่น
- Simulation ทดสอบโดยไม่มี Canvas ได้ และเพิ่มเครื่องบินที่ใช้กลไกเดิมผ่านข้อมูลได้
- Multiplayer ยังไม่ต้องมีใน Offline release แต่ core ไม่อ่าน DOM, React หรือ WebSocket

## 7. ความเสี่ยงที่ต้องพิสูจน์ก่อนขยาย

| ความเสี่ยง | สิ่งที่จะทำให้รู้เร็ว |
|---|---|
| ความเร็วสวยแต่ยิงไม่โดน | P4 gun duel วัด firing window, target visibility, เวลา re-engage |
| Cobra กลายเป็นปุ่มชนะฟรี | วัด nose rotation กับ path rotation และช่วงเสียเปรียบหลังท่า |
| ไล่แก้ค่าสมจริงจน flight model โตไม่หยุด | จำกัด profile เป็นกลุ่มพารามิเตอร์ที่อธิบายได้; ปรับทีละกลุ่มจาก scenario |
| ทุกลำต่างแค่ skin | ใช้ bot script เดียวกันวัด turn, acceleration, PSM cost และ recovery |
| GLB หนักเมื่อมีหลายเครื่อง | วัดเวลาเฟรมในแมตช์ 5v5 ขณะมีเครื่องบินและมิสไซล์ใกล้กล้อง |
| Objective mode ไม่เข้ากับเครื่องบินที่หยุดนิ่งไม่ได้ | ทดสอบรัศมีจุดยึด/เพดาน/โซนธงด้วยบอทและ playtest ก่อนทำ map สวย |
| Campaign ต้องใช้ content ใหม่จำนวนมาก | เริ่มจาก M01 ที่ใช้แค่ air combat; mission ที่ระบบยังไม่พร้อมแสดงเป็น PLANNED; ตัดสินวิธีโจมตีภาคพื้น (D16) ก่อนสร้างเป้าภาคพื้นและ maps |
| ข้อความ overlay อ่านยากบนโมเดล | vignette/scrim แบบ gradient และตรวจ contrast บนทุกลำ ไม่ใช้ glow |
| แยกไฟล์แต่ยังพันกัน | ตรวจ dependency และผู้เขียน state; ห้าม renderer เรียก damage/reset โดยตรง |
