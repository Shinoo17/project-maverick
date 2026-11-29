# 23 — Match Loop: TDM 1v1 ถึง 2v2 แบบเล่นจบได้

[กลับ Master Plan](../../MASTER_PLAN.md) · P4 → P5 · พึ่ง [09](09-offline.md) (กติกา), [08](08-bots.md), [07](07-weapons-and-damage.md), [20](20-game-shell.md) · ร่าง 2026-11-29 ยังไม่เริ่ม code

เอกสารนี้บอกว่า match loop จะสร้างอย่างไรบนโค้ดปัจจุบัน กติกา (เวลา, score limit, เครดิต kill, respawn, protection) เป็นของ 09 ที่นี่เป็นแผนลงมือ: ไฟล์ไหน แก้ตรงไหน ทำตามลำดับใด และทดสอบอะไร

ขอบเขต: Team Deathmatch แบบ 1v1 ก่อน แล้วขยายเป็น 2v2 กับ ally bot โหมด objective สี่โหมด (Control Point, ชิงธง, Priority Target, Flyover) อยู่นอกขอบเขต แต่โครงที่วางต้องรองรับโดยไม่ต้อง refactor

## สภาพโค้ดตอนนี้ (สิ่งที่ match ต้องแก้)

| เรื่อง | ตอนนี้ | match ต้องการ |
|---|---|---|
| Respawn ผู้เล่น | ปุ่ม Respawn เรียก `resetFlight()` → `runtime.reset()` สร้าง world ใหม่ทั้งหมด | เกิดใหม่ภายใน runtime โดย score, เวลา และศัตรูยังอยู่ |
| Respawn ศัตรู | `droneRespawnTick` ของ Playground เกิดหน้าผู้เล่น 3 km แบบ merge | ใช้ระบบ respawn ของ match ระบบเดียว ปิด `droneRespawnTick` ใน match |
| ตายแล้ว | ซากตกจนถึงพื้น (14–35 s จากความสูง) แล้ว `onDown()` เรียก `pause()` และเปิดเมนู | ไม่เปิดเมนู ไม่ pause นับถอยหลัง respawn แล้วบินต่อ |
| Scene reset | rig, gunnery, effects, sound, aim reset เฉพาะเมื่อ `session.resetId` เปลี่ยน | ต้องมีสัญญาณต่อ life ของผู้เล่น |
| Id ต่อ life | `'aircraft-1'` และ `aircraft[0]` hardcode ใน 9 ไฟล์ renderer ผูกกับ `drone-1` | ใช้ id คงที่ต่อ slot พร้อมตัวนับ life (ดู "ข้อเบี่ยงจาก 09") |
| เครดิต kill | `reportDeaths` รู้แค่ kill ใน tick เดียวกัน | ชนพื้นภายใน 8 s หลังโดนศัตรูยิง ให้เครดิตผู้ยิงคนล่าสุด (09) |
| ทีม | ไม่มี bot `perceive`, radar, targeting และ seeker เลือกทุกลำที่ไม่ใช่ตัวเอง | `team` ต่อ aircraft และ friendly fire ปิด |
| ศัตรูหลายลำ | renderer วาด drone ได้ลำเดียว `TargetDrone` ใช้ `targetDrone.aircraftId` = Su-57 ตายตัว vapor วาดได้ลำเดียว | วาด N ลำ ตาม `aircraftId` ของแต่ละลำ |
| ทางเข้า | PVE Setup › START เรียก `launchFlight('pve')` แต่เปิด free flight | สร้าง match session จาก `pveSetup` |
| แผนที่ | canyon บน flat-range เริ่มที่ x = 3.5 km หน้าจุดเกิด bot ไม่หลบหิน | จุดเกิดของ match อยู่ห่าง canyon |

## สถาปัตยกรรม

### Match state อยู่ใน WorldState และเดินใน tick

```ts
// src/game/match/types.ts
interface MatchState {
  phase: 'countdown' | 'playing' | 'ended'
  phaseTick: number                    // tick ที่เข้า phase นี้
  endTick: number                      // tick ที่หมดเวลา (countdown + timeLimit)
  scoreLimit: number
  teams: { ally: number; enemy: number }
  pilots: Record<string, PilotRecord>  // key = slot id
  result?: { winner: 'ally' | 'enemy' | null; reason: 'score' | 'time'; tick: number }
}
interface PilotRecord {
  slotId: string; team: 'ally' | 'enemy'; callsign: string
  kills: number; deaths: number; life: number
  respawnTick?: number                 // ตายแล้ว: tick ที่จะเกิดใหม่
  protectedUntil?: number              // tick ที่ protection หมด
  lastHit?: { sourceId: string; tick: number }  // สำหรับเครดิต crash ภายใน 8 s
}
```

- `WorldState.match?: MatchState` ไม่มีใน Playground จึงไม่กระทบ session เดิมและ replay เดิม
- `src/game/match/` เป็นโมดูลแยก: `createMatch(config)`, `stepMatch(world, events, tick)` และ `tdm.ts` ที่ให้กติกาของโหมด GameRuntime เรียก `stepMatch` ครั้งเดียวท้าย tick หลัง `reportDeaths` ห้ามมี `if (mode === 'tdm')` กระจายใน combat, flight หรือ bot (09)
- เพราะ state อยู่ใน world และใช้ simulation tick ทำให้ pause, replay และ determinism ใช้ได้ทันที ห้ามเก็บ match state ใน React state ของ FlightPage
- event ใหม่: `match-phase` (countdown → playing → ended), `pilot-respawned` (slotId, life) และ `match-ended` ซึ่งมีอยู่แล้วใน union แต่ยังไม่มีใครส่ง

### Session config

`SessionConfig.mode` มี `'offline'` อยู่แล้ว เพิ่ม:

```ts
match?: {
  gameMode: 'tdm'
  timeLimitSeconds: number
  scoreLimit: number
  weapons: 'guns' | 'full'                 // เลือกใน PVE Setup ใช้กับทุกลำ
  roster: { slotId: string; team: 'ally' | 'enemy'; aircraftId: AircraftId; control: 'pilot' | 'bot'; callsign: string; bot?: BotSetup }[]
}
```

`validateSession` ตรวจว่ามี pilot หนึ่งคนเป็น slot แรก (`aircraft-1`) ทีมไม่ว่าง และห้ามใช้ `targetDrone` หรือ `course` คู่กับ `match`

### Respawn ภายใน runtime

- `GameRuntime.respawnSlot(slotId)` สร้าง aircraft ใหม่ที่ index เดิม (HP, ammo, flares, heat เต็ม) ด้วย `createAircraft` ตัวเดิม bot ได้ `BotState` และ steering ใหม่ (ตามที่ `createDrone` ทำอยู่)
- ตอนเกิดใหม่ต้องล้างสิ่งที่ชี้ไปที่ life เก่า: missile ที่ `targetId` = slot นั้นเปลี่ยนเป็นไม่มีเป้า (บินต่อจนหมดหรือ self-destruct) `targeting.targetId` ของลำอื่น และ `bot.contact`
- จุดเกิด: `src/game/match/spawns.ts` จุดเกิดของแต่ละทีมประกาศใน `MapDefinition` (ฝั่งละ 2–4 จุด) เลือกจุดที่ห่างศัตรูมากที่สุด ขั้นต่ำ 1,500 m หันหัวเข้ากลางสนาม ห้ามอยู่ใน `canyonBounds` ถ้าไม่มีจุดผ่านเกณฑ์ ให้ใช้จุดที่คะแนนสูงสุด (09)
- FlightScene อ่าน `match.pilots['aircraft-1'].life` ถ้าเปลี่ยน ให้ reset rig, gunnery, effects ของผู้เล่น, sound และ aim (ทางเดียวกับ `resetId` แต่ไม่สร้าง runtime ใหม่) ซากเก่ายังตกต่อเป็นภาพอย่างเดียว

### Gate ของ countdown และ protection

- Countdown 3 s: บินได้ แต่ `stepGuns` และ `stepMissiles` ไม่รับ trigger, launch และ countermeasure bot ยังไม่ยิง clock ของ match ยังไม่เดิน
- Protection 2 s หลังเกิด: ยิงไม่ได้ และ `applyHits` ไม่ทำ damage ถ้ากดยิงหลัง 0.5 s ให้ protection จบก่อนส่ง weapon intent (09)
- เมื่อ phase = `ended`: หยุดการยิงทั้งหมด จับ world ไว้ 2 s เพื่อดูผล แล้วขึ้นหน้า Results

### Teams (วางไว้ตั้งแต่ M0 ใช้จริงใน M3)

- `AircraftState.team?: 'ally' | 'enemy'` ไม่มีใน Playground
- helper เดียว `isHostile(a, b)` ใน `src/game/combat/teams.ts` ใช้ใน bot `perceive` / `perceiveThreats`, `radarContacts`, `stepTargeting`, `stepSeeker` และ RWR
- Friendly fire ปิด: round ยังชนลำฝ่ายเดียวกันได้ (หายไป) แต่ไม่ทำ damage ทางเลือกนี้ทำให้กระสุนไม่ทะลุเพื่อน

## ข้อเบี่ยงจาก 09

1. **Id ต่อ life:** 09 ให้สร้าง id ใหม่ทุก life ที่นี่ใช้ id คงที่ต่อ slot พร้อม `life` แทน เพราะ `aircraft-1` hardcode ใน 9 ไฟล์ และ `drone-1` ใช้วิธีนี้อยู่แล้ว ผลเหมือนกันถ้าล้าง missile, target และ contact ตอนเกิดใหม่ บันทึกเป็น D21 ใน 19
2. **1v1 ใช้ `drone-1` ไปก่อน:** M1 ให้ศัตรูหนึ่งลำเป็น entity `drone-1` เดิม จึงได้ render, wreck, target box และ HP bar ทันที M3 เปลี่ยนเป็น roster N ลำ

## ลำดับงาน

### M0 — Match core แบบไม่มี UI (09 งานข้อ 1)

- `src/game/match/` (types, createMatch, stepMatch, tdm, spawns, credit)
- `SessionConfig.match`, `WorldState.match`, `AircraftState.team`, `lastHit`
- `GameRuntime`: `respawnSlot`, ล้าง target ตอนเกิดใหม่, gate countdown/protection/ended, ปิด `droneRespawnTick` และ practice/course ใน match
- จุดเกิดของทีมใน `flat-range` (ห่าง canyon) และใน dev grid สองแผนที่
- Test (`tests/match.test.ts`) รันแบบ headless ด้วย bot ทั้งสองฝั่ง:
  - countdown บล็อกการยิง; ครบ score limit ชนะ; หมดเวลาแล้วเสมอคือ draw
  - ตายพร้อมกันนับทั้งคู่; kill ครบ limit ใน tick เดียวกับหมดเวลา
  - ชนพื้นภายใน 8 s หลังโดนยิงให้เครดิตผู้ยิง; หลัง 8 s เป็น environmental ไม่ให้แต้ม
  - missile ที่ล็อก life เก่าไม่ไล่ life ใหม่; protection กันดาเมจและหมดเมื่อกดยิงหลัง 0.5 s
  - replay ของ match ให้ผลเหมือนเดิม (ids, คะแนน, tick ที่จบ)
- flight goldens และ test เดิมต้องผ่านไม่เปลี่ยน

**ผ่านเมื่อ:** match 1v1 bot-vs-bot จบเองใน test ด้วยผลที่ถูก และ Playground เหมือนเดิมทุกอย่าง

**สถานะ (2026-11-29): สร้างแล้ว ยังไม่ commit บน branch `feat/match-loop`**
- ไฟล์ใหม่: `src/game/match/config.ts` (MatchConfig, matchRules, `slotId`), `match.ts` (phase, clock, gate, credit, respawn), `tdm.ts` (กติกาคะแนน), `spawns.ts`, `src/game/combat/teams.ts` (`isHostile`)
- แก้: `SessionConfig.match` + `validateMatch`, `WorldState.match`, `AircraftState.team`, event `match-phase` / `match-kill` / `pilot-respawned` / `match-ended` (เปลี่ยนจาก `winnerId` เป็น `winner: Team | null` + `reason`), `applyHits(…, canHurt)`, `candidates()` ใน targeting และ bot `perceive` กรองด้วย `isHostile`
- `MapDefinition.match` (centre + จุดเกิดทีมละ 3 จุด) ใน flat-range (ฝั่งตะวันตก ห่าง canyon) และ dev grid สองแผนที่ (`devGridMatch`)
- Team filter ทำตั้งแต่ M0 แล้ว (เดิมวางไว้ M3) เพราะเล็ก และทำให้ test 2v2 แบบ headless ได้เลย; M3 เหลือ render หลายลำ, vapor, สีทีม และ UI
- `tests/match.test.ts` 15 test ผ่าน: กติกา phase/score/time/credit/protection, validation, จุดเกิด + guns-only, countdown กันยิง, ไม่ทำ damage เพื่อน, protection กัน damage จริงใน runtime, หลังจบไม่มี damage (รวมกระสุนที่บินอยู่), เพื่อนร่วมทีมที่เกิดใน tick เดียวกันได้คนละจุด, crash credit + respawn ที่จุดปลอดภัย + protection, bot-vs-bot จบเองและเล่นซ้ำได้ผลเหมือนเดิม, 2v2 ไม่ยิง/ไม่ล็อกเพื่อน
- missile ที่ไล่ life เก่า: `stepMissile` ตั้ง `targetId = ''` เองตั้งแต่ tick ที่เป้าตาย การล้างใน `respawnMatchSlots` เป็นด่านสำรอง จึงไม่มี test แยก
- จุดเกิดซ้อน: `respawnPose` ให้จุดที่มีเพื่อนอยู่ภายใน 500 m เป็นลำดับสุดท้าย
- bot-vs-bot และ 2v2 ใน test ตายด้วยอาวุธทั้งหมด ยังไม่เห็นการบินหลุดเข้า canyon (edge guard ของ bot หมุนเข้าหา origin ไม่ใช่ centre ของ match)
- test ทั้งชุด: ผ่านทั้งหมดยกเว้น 9 test กล้องใน `example/flight-control/tests/camera.test.ts` ที่พังอยู่ก่อนแล้ว
- ยังไม่ทำ: ใน M0 ไม่มี replay ผ่าน `runFlightReplay` (รับเฉพาะ Playground) จึงใช้การรัน match เดียวกันสองรอบเทียบผลแทน

### M1 — TDM 1v1 เล่นได้จนจบ

- FlightPage: เปิดจาก `'pve'` ให้สร้าง session `mode: 'offline'` จาก `pveSetup` (เครื่องผู้เล่น, map, difficulty, `enemyAircraft[0]`)
- `TargetDrone` วาดตาม `aircraftId` ของศัตรูจริง ไม่ใช่ Su-57 ตายตัว (F-22 เป็นศัตรูได้)
- ตายใน match: ซากตก กล้องตามซาก แล้วตัดไปเครื่องใหม่ตามกติกาของ Q1 ไม่เปิดเมนู ไม่ pause
- Match HUD (`MatchHud.tsx`): เวลาที่เหลือ, คะแนนสองทีม / limit, countdown "3-2-1 FIGHT", นับถอยหลัง respawn, ป้าย protection
- Pause menu ใน match: ซ่อน sortie setup (เปลี่ยนแล้ว world ต้อง reset) เหลือ Resume, Restart match, Settings และ Exit
- หน้า Results (`MatchResults.tsx`): ชนะ/แพ้/เสมอ, คะแนนทีม, K/D ของแต่ละนักบิน, เวลา ปุ่ม Rematch (session เดิม), Setup (กลับ PVE Setup), Home
- PVE Setup: ข้อความ `pveNoBotsYet` เปลี่ยนเป็นสถานะจริง ล็อก team size ไว้ที่ 1v1 จนถึง M3 เพิ่มตัวเลือก WEAPONS (Guns only / อาวุธเต็ม) และ SCORE LIMIT (3 / 5 / 10 kills ต่อนักบิน)
- เก็บผล match ล่าสุดใน localStorage แบบมี version (`maverick.matchHistory.v1`) ไม่เก็บ object ของ Three.js

**ผ่านเมื่อ:** เริ่มจาก Home › PVE › START เล่นจนชนะ/แพ้/เสมอ กด Rematch ได้รอบใหม่ที่ไม่มี state เก่าเหลือ ตรวจใน browser ไม่มี console error

**สถานะ (2026-11-29): สร้างแล้ว ยังไม่ commit บน branch `feat/match-loop`**
- Route `#/match` = `FlightPage` โหมด match (key ตาม route จึงได้ session ใหม่ทุกครั้ง) PVE Setup › START และ PLAY บน Home เปิด route นี้ ออกจาก match กลับ PVE Setup
- `matchSession.ts`: `buildMatchConfig` สร้าง match จาก `pveSetup` (ล็อก 1v1 ด้วย `playableTeamSize` แม้ setting เก่าเก็บ 2v2), `matchSessionConfig`
- `PveSetup` เพิ่ม `weapons` (`guns` / `full`) และ `killsPerPilot` (3 / 5 / 10) หน้า PVE Setup มีแถว อาวุธ และ KILL เพื่อชนะ; แถวกติกาเดิมย่อเป็นบรรทัดเดียว (เวลา · ใครถึงกี่ kill ก่อนชนะ) เพราะคอลัมน์ขวาล้นทับปุ่มเริ่ม
- FlightScene: สร้าง runtime แบบ match, ศัตรูวาดตาม `aircraftId` ด้วยสีของเครื่องเอง (ไม่ใช่ drone สีส้ม), wreck model แยกตามแบบเครื่อง (`DroneWrecks aircraftIds`), ตรวจ respawn ของผู้เล่นจาก `match.pilots[id].life` ใน snapshot แล้วส่งซากที่ยังตกให้ slot (`effects.releaseOwn`) และ reset กล้อง/เล็ง/gunnery/เสียง; ใน match ตายแล้วไม่เปิดเมนูและไม่ pause
- `MatchHud.tsx`: คะแนนสองทีม + เวลาที่เหลือด้านบนกลาง, นับถอยหลัง 3-2-1 + ลุย, "ถูกยิงตก/ชนพื้น · เกิดใหม่ใน x วินาที", ป้าย โล่หลังเกิด, ป้ายผล ชนะ/แพ้/เสมอ
- `MatchResults.tsx`: ผล, เหตุผล, เวลา, คะแนน, ตาราง K/D ทุกนักบิน, ปุ่ม เล่นอีกครั้ง / ตั้งค่า PVE / หน้าหลัก; ขึ้นหลังจบ 2 s ตามเวลา simulation
- Pause menu ใน match: ไม่มี sortie strip, drawer และ LAB; มีบรรทัดอธิบาย match และปุ่ม เริ่มแมตช์ใหม่; ปุ่มเปิดบินไม่เรียก reset ตอนตาย
- `matchHistory.ts`: บันทึกผลล่าสุด 20 รายการใน `maverick.matchHistory.v1` ครั้งเดียวต่อผล
- Test: `tests/match.test.ts` เพิ่ม 3 test (สร้าง match จาก setup + ล็อก 1v1, parse field ใหม่, บันทึก/parse history) รวม 18 ผ่าน; ทั้งชุดเหลือแค่ 9 test กล้องที่พังอยู่ก่อน; `vite build` ผ่าน (`npm run build` ติด prebuild ที่รัน test ทั้งชุดจึงล้มเพราะ 9 test นั้นอยู่แล้ว)
- ตรวจใน browser (keyboard preset): countdown, bot ยิงผู้เล่นตกและผู้เล่นเกิดใหม่ซ้ำได้, ชนพื้นแล้วขึ้นป้ายเกิดใหม่, บังคับหมดเวลาแล้วขึ้นป้ายผล → Results → เล่นอีกครั้งได้ match ใหม่ (คะแนน 0, countdown), หน้า PVE Setup ไม่ล้น, ไม่มี console error
- ยังไม่ได้บินด้วยมือ (mouse) ทั้ง match; ค่าเวลา/ตำแหน่งเกิดยังเป็นค่าทดลอง

### M2 — Feedback ของ match

- Kill feed มุมจอ ("VIPER 1-1 ▸ BOT-1 · GUN"), hit marker / เสียงยืนยัน kill
- สัญลักษณ์ protection บนเครื่อง (ผู้เล่นและศัตรู) และเสียงเตือนตอนเวลาเหลือ 30 s
- Spawn ไม่หันเข้าศัตรูทันที (เกิดแบบ merge ห่าง ≥ 1,500 m ตาม 09) และปรับค่าจาก playtest

**สถานะ (2026-11-30): สร้างแล้ว ยังไม่ commit บน branch `feat/match-loop`**
- Kill feed อยู่ใน `MatchState.feed` (`KillRecord` ล่าสุด 5 รายการ, เขียนใน `recordDeaths`) ไม่ใช่ React state จึงเล่นซ้ำได้และหยุดตาม pause; `weaponId` ของนัดสุดท้ายส่งผ่าน `DamageApplied` → `killers` → `MatchDeath` → event `match-kill` (event `damage-applied` และ `aircraft-destroyed` รูปร่างเดิม)
- `MatchHud`: feed มุมขวาบน แสดง 6 s ตามเวลา simulation, ใหม่สุดอยู่บน, "ผู้ยิง ▸ ผู้ตาย · ปืน/มิสไซล์/ชนพื้น/ตกเอง" สีตามทีม บรรทัดที่เกี่ยวกับผู้เล่นมีขอบเหลือง; ชนพื้นที่ได้เครดิตแสดงผู้ยิงด้วย
- นาฬิกาเปลี่ยนเป็นสีเหลืองอำพันและกะพริบ 3 ครั้งเมื่อเหลือ ≤ 30 s (`WARN_SECONDS`)
- เสียง (`src/render/matchTones.ts`, synth ใน channel warning): kill ของผู้เล่น (รับจาก `match-kill` จึงรวมชนพื้นที่ได้เครดิต) เป็นโน้ตขึ้นสามตัว; เหลือ 30 s เป็น beep สามครั้ง hit marker, SPLASH และเสียง hit knock มีอยู่แล้วจาก P4
- Protection บนเครื่อง: `src/render/spawnShield.ts` เปลือกฟ้าใส (fresnel) รอบเครื่องผู้เล่นและศัตรู หายใจช้าๆ และกะพริบใน 0.5 s สุดท้าย ของศัตรูอยู่ใน group ที่ขยายตามระยะ ของผู้เล่นจางกว่า (45%) เพราะกินพื้นที่กล้อง chase; target box ขึ้น SHIELD ใต้แถบ HP อ่านค่าสดจาก `protectedUntil` ทุก frame เพราะการกดยิงจบ protection ก่อนเวลาได้
- Spawn: `respawnPose` หันหัวให้ศัตรูใกล้สุดอยู่นอก ±30° (`matchSpawn.offNoseDeg`) และลดอันดับจุดเกิดที่จมูกศัตรูชี้อยู่ (ภายใน 4 km, กรวย 30°) การเกิดครั้งแรกยังเป็น head-on เหมือนเดิม
  - วัดจาก bot-vs-bot 12 match ต่อค่า (6 seed × guns/full): ก่อนแก้ ศัตรูอยู่ห่างจมูก 3–38° (ส่วนใหญ่ < 20°); ในโหมดอาวุธเต็ม ตายภายใน 10 s: 0° 4 ครั้ง, 30° 2 ครั้ง, 60° 9 ครั้ง, 90° 6 ครั้ง (guns-only ไม่ต่างกัน) 60–90° แย่ลงชัดเพราะเครื่องที่หันหนีต้องเสียเวลาเลี้ยวกลับ ส่วน 0° กับ 30° ต่างกันอยู่ในระดับ noise จึงเลือก 30° เพราะตรงกับข้อกำหนดว่าไม่เกิดหันหัวเข้าศัตรู ค่าทั้งหมดยังเป็นค่าทดลองรอ playtest
- Test: `tests/match.test.ts` 20 ผ่าน (เพิ่ม feed, spawn heading/กรวยจมูก, weaponId ใน bot-vs-bot); ทั้งชุดเหลือแค่ 9 test กล้องเดิม; `vite build` ผ่าน
- ตรวจใน browser (keyboard preset): feed ทั้งยิงตก/ชนพื้นมีเครดิต/ชนพื้นเอง, SHIELD บน target box, bubble ทั้งสองลำ, นาฬิกาเหลือง 0:30, oscillator ของเสียง kill และเตือนเวลาเล่นจริง ไม่มี console error ยังไม่ได้ฟังด้วยหูและยังไม่ได้บินด้วย mouse

### M3 — 2v2 และ ally bot

- Roster N ลำใน runtime แทน `drone-1` ลำเดียว; renderer วาดทุกลำตาม `aircraftId` และสีทีม (เพื่อนฟ้า ศัตรูแดง/ส้ม)
- `isHostile` ในทุกจุดที่เลือกเป้า; friendly fire ปิด; target box แสดงชื่อและทีม
- vapor ของหลายลำ (ตอนนี้ CondensationVolume วาดลำเดียว) หรือยอมให้มีแค่ผู้เล่นใน M3
- Bot เลือกเป้าแบบไม่รุมลำเดียวเกินไป; ally bot บินกับผู้เล่น
- วัด performance 4 ลำตาม budget ใน 17; เปิด team size 2 ใน PVE Setup

**ผ่านเมื่อ:** 2v2 เล่นจนจบ เพื่อนไม่ยิงกันเอง ไม่มีใครล็อกเพื่อน fps อยู่ใน budget

**สถานะ (2026-11-30): สร้างแล้ว ยังไม่ commit บน branch `feat/match-loop`**
- Roster N ลำใน runtime มีตั้งแต่ M0 (`aircraft-1..n`) ไม่ได้ใช้ `drone-1`; M3 เปิด `playableTeamSize = teamSizeRange.max` (2) PVE Setup ที่บันทึก 2v2 ได้ ALLY-1 และ BOT-1/BOT-2 จริง
- Renderer: `MatchAircraft` (ใน `TargetDrone.tsx`) วาดทุก slot ยกเว้นผู้เล่น หนึ่ง view ต่อ slot id ตาม `aircraftId` และสีเครื่องเอง เอียงสีเล็กน้อยตามทีม (เพื่อนฟ้า ศัตรูแดง, 22% + glow 0.12) ให้เครื่องแบบเดียวกันคนละทีมแยกได้; ทุก slot มี spawn shield ของตัวเอง; `WRECK_SLOTS` 2 → 4; Playground `drone-1` เหมือนเดิม
- Vapor (CondensationVolume) ยังวาดเฉพาะผู้เล่น ตามที่แผนยอมไว้; เสียงเครื่องลำอื่นใน `flightSound` แยก voice และ fly-by ตาม entity id อยู่แล้ว (อ่านโค้ดยืนยัน)
- มิสไซล์ยังจุดชนวนใกล้เพื่อนได้ (proximity fuse ตรวจทุกลำ) ไม่ทำ damage แต่มีลูกไฟและเสียงที่เพื่อน เหมือนกติกาของกระสุนปืน
- "ally bot บินกับผู้เล่น" ทำเป็นการเลือกเป้า (ช่วยไล่ศัตรูที่ไล่เพื่อน) ไม่ใช่การบินหมู่ ยังไม่ได้วัดว่าคุ้มกันผู้เล่นได้จริงแค่ไหน
- IFF บน HUD (`iffSymbols.ts`): เครื่องลำอื่นที่อยู่ในจอมีเครื่องหมายเหนือเครื่อง เพื่อน = caret ฟ้า + callsign, ศัตรู = diamond แดง + callsign (ลำที่อยู่ใน target box ใช้กรอบแทน) จางลงหลัง 4 km หายที่ 7 km; target box ใช้ callsign เช่น "BOT-1 · SU-57"
- Radar scope: เพื่อนเป็นวงกลมฟ้าเห็นเสมอ (เหมือน datalink) มิสไซล์เพื่อนเป็นจุดฟ้าและไม่เป็น threat; carets บน heading tape เฉพาะศัตรู
- Team datalink (`src/game/combat/datalink.ts`, เจ้าของตัดสิน 2026-11-30): ศัตรูที่เพื่อนร่วมทีมเห็น (radar ของเพื่อน หรือระยะสายตา 2 km) ขึ้นบน scope ของทุกคนในทีมไม่ว่าหันไปทางไหน เป็น diamond แดงจางมีจุดตรงกลาง; **เห็นอย่างเดียว lock ไม่ได้** การ lock ยังต้องอยู่ในกรวย radar ของตัวเอง; ใช้กับ bot ทั้งสองฝั่ง (`perceive` นับศัตรูที่อยู่ในระยะ sensor ของเพื่อนร่วมทีมด้วย); Playground ไม่มี link; test ใน `tests/datalink.test.ts`
- RWR/MAWS: radar และมิสไซล์ของเพื่อนไม่เตือน (เดิม MAWS เตือนมิสไซล์เพื่อนที่บินผ่าน และ bot ฝ่ายเดียวกันจะปล่อย flare หนีมิสไซล์เพื่อน)
- Aim assist, gun lock, seeker ใช้ `targeting.targetId` ที่กรอง `isHostile` แล้วตั้งแต่ M0 จึงไม่ดูดเข้าเพื่อน
- Bot teamwork (`perceive`): แต่ละเพื่อนร่วมทีมที่ไล่เป้าเดียวกันอยู่ทำให้เป้านั้นดูไกลขึ้น ×(1 + 0.6) และศัตรูที่ไล่เพื่อนร่วมทีมอยู่ดูใกล้ลง ×0.6 (ally bot ช่วยผู้เล่น) อ่านจาก snapshot `engagementsOf` ก่อน bot ตัดสินใจใน tick จึงไม่ขึ้นกับลำดับ
  - วัด 2v2 bot ทั้งหมด 8 match (4 seed × guns/full, 3 นาที): ศัตรูสองลำไล่เป้าเดียวกัน 81% → 41% ของเวลา, รุมผู้เล่นพร้อมกัน 45% → 22%
- Performance: browser 2v2 frame median 8.3 ms p95 8.7 ms (ติด 120 Hz cap จึงต่ำกว่าจริงไม่ได้) budget ของ 17 คือ 60 FPS p95 ≤ 16.7 ms; simulation ใน node 2v2 p95 0.13 ms ต่อ tick (budget ≤ 3 ms)
- Test: `match.test.ts` 21 ผ่าน (2v2 กระจายเป้า + เล่นซ้ำได้ผลเดิม, ไม่มี RWR จากเพื่อน, สร้าง roster 2v2/1v1 จาก setup, history 2v2) และ `rwr.test.ts` เพิ่มกรณีเพื่อน; ทั้งชุดเหลือ 9 test กล้องเดิม; `vite build` ผ่าน
- ตรวจใน browser (2v2 จาก PVE Setup ที่บันทึกไว้, keyboard ผ่าน `__flight.preset`): ALLY-1 caret ฟ้า ไม่ถูก lock, BOT-1 ใน target box, BOT-2 diamond แดง, radar วงกลมฟ้า + มิสไซล์เพื่อนสีฟ้า, RWR มีแต่ศัตรู, feed "BOT-1 ▸ ALLY-1 · ปืน", บังคับหมดเวลาแล้ว Results แสดง 4 นักบินไม่ล้น, history บันทึกศัตรูสองลำ, เล่นอีกครั้งได้ 2v2 ใหม่ (คะแนน 0, life 1 ทุกลำ), ไม่มี console error ยังไม่ได้บินด้วย mouse และยังไม่ได้เล่น 2v2 จนจบด้วยมือ
- Test กระจายเป้าแยกได้จริง: ปิดน้ำหนัก teamwork แล้ว seed เดียวกันได้ 78% และ test ล้ม

### 5v5 (2026-11-30, คำขอของเจ้าของหลัง M3)

ยังไม่ commit บน `feat/match-loop`
- `teamSizeRange.max` 2 → 5; ค่าเริ่มต้นของ `allyAircraft` 4 ลำ และ `enemyAircraft` 5 ลำ (สลับ Su-57/F-22) setup เก่าที่มีน้อยกว่าเติมด้วยค่าเริ่มต้น
- จุดเกิดทีมละ 5 จุดใน flat-range และ dev grid (แถวเดิม 3 จุด + 2 จุดห่างออกมา 500 m ทางกลางสนาม) test ตรวจว่าทุกแผนที่ match มีจุดพอสำหรับทีมใหญ่สุดและห่างกัน ≥ 500 m
- `WRECK_SLOTS` 4 → 6 (ซากเกินนั้นระเบิดกลางอากาศ)
- PVE Setup: ตั้งแต่ 3v3 รายชื่อเหลือบรรทัดเดียวต่อเครื่อง และคอลัมน์ขวาบีบระยะ จึงไม่ทับปุ่มเริ่มที่ความสูงจอ 800 px (ยังไม่ได้ลองจอเตี้ยกว่านี้)
- Results: ตารางสองทีมใช้คอลัมน์คงที่ให้ตรงกัน แสดง 10 นักบินได้พอดี
- Performance: simulation ใน node 5v5 p95 0.30 ms ต่อ tick (2v2 0.19 ms; budget ≤ 3 ms); browser 5v5 (guns only, ผู้เล่นบินตรง) frame median 8.3 ms p95 9.2 ms p99 16.5 ms ที่ 120 Hz cap (budget 60 FPS p95 ≤ 16.7 ms) ยังไม่ได้วัดตอนการต่อสู้หนักรอบตัวผู้เล่นและตอนมิสไซล์เยอะ
- Test: 5v5 bot match เล่นจนจบ ไม่ทำ damage เพื่อน และ 10 ลำเกิดคนละจุด

### หลังจากนี้ (นอกแผนนี้)

โหมด objective ทั้งสี่ (P5b) ใช้ `stepMatch` + โมดูลกติกาต่อโหมด และ objective ใน `MapDefinition`; IR/guns-only toggle ถ้า Q2 เลือก guns-only ก่อน

## ค่าเริ่มต้นจาก 09 (ยืนยันแล้วในเอกสารเดิม)

- TDM: 5 นาที หรือ `10 × teamSize` kills อย่างใดถึงก่อน; หมดเวลาแล้วเท่ากันคือเสมอ ไม่มี overtime
- Countdown 3 s; respawn หลังตาย 3 s; protection 2 s
- Kill ศัตรู +1 ให้ผู้ยิงและทีม; ชนเอง/ออกนอกสนามไม่หักคะแนน
- ทางเข้า: PVE Setup › START (มีอยู่แล้ว)

## คำตอบของเจ้าของ (2026-11-29)

1. **Respawn กับซากที่ตกนาน:** ตัดไปเครื่องใหม่ที่ 3 s หลังตาย ซากยังตกต่อเป็นภาพ
2. **อาวุธ:** เลือกใน PVE Setup ระหว่าง Guns only กับอาวุธเต็ม ผู้เล่นและ bot ใช้ชุดเดียวกัน (`match.weapons`) ใน guns-only bot ใช้ loadout `gun` และ station missile ของทุกลำว่าง ข้อนี้แทน "1v1 guns-only" ของ 09
3. **Score limit:** เลือกใน PVE Setup จาก preset 3 / 5 / 10 kills ต่อนักบิน (คูณ teamSize) ค่าเริ่มต้น 10 ตาม 09 เวลายังเป็น 5 นาที
4. **วิธี respawn:** เกิดใหม่อัตโนมัติเมื่อนับถอยหลังครบ
