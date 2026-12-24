# การทำงานของแมตช์ Team Deathmatch

[สารบัญ](../README.md) · [ตั้งค่าและกติกา](09-offline.md) · [HUD](12-hud-and-feedback.md)

## จากหน้าตั้งค่าถึงผลการแข่งขัน

1. [matchSession.ts](../../src/features/flight/matchSession.ts) สร้าง `MatchConfig` จากเครื่องที่เลือก นามเรียกขาน และ PVE Setup ผู้เล่นเป็น `aircraft-1` ตามด้วยบอทฝ่ายเดียวกันและฝ่ายตรงข้าม ทุกช่องใช้กติกาอาวุธเดียวกัน
2. [GameRuntime](../../src/game/runtime/GameRuntime.ts) สร้างเครื่องตามรายชื่อและใช้จุดเกิดจาก `MapDefinition.match` ตอนเริ่มทุกลำหันเข้าจุดกลางสนาม
3. [match.ts](../../src/game/match/match.ts) เปลี่ยนสถานะ `countdown → playing → ended` ตาม tick ของโลก ตรวจเวลาหมดก่อนประมวลผลคำสั่ง รวบรวมความเสียหายและเหตุเสียชีวิตก่อนส่งให้ [tdm.ts](../../src/game/match/tdm.ts) ตัดสินผล ปิดการทำความเสียหายเมื่อจบแล้ว
4. [MatchHud](../../src/features/flight/MatchHud.tsx) อ่านคะแนน เวลา และรายการยิงตกจาก telemetry ส่วน [MatchResults](../../src/features/flight/MatchResults.tsx) แสดงผลในหน้าต่างพักเกม [ประวัติ](../../src/features/flight/matchHistory.ts) เก็บผลล่าสุดไว้ในเบราว์เซอร์

## การเกิดใหม่และข้อมูลทีม

[spawns.ts](../../src/game/match/spawns.ts) ลดลำดับจุดที่เพื่อนกำลังใช้อยู่หรืออยู่หน้าปืนศัตรู แล้วพิจารณาระยะถึงศัตรูที่ใกล้ที่สุด ถ้าหันเข้ากลางแมตช์แล้วเจอศัตรูตรงหน้า จะเบนหัวให้ห่างอย่างน้อย 30° ใช้รหัสช่องเดิมตลอดแมตช์และเพิ่ม `pilots[id].life` เมื่อเกิดใหม่ เวลาและเงื่อนไขเกราะอยู่ใน [matchRules](../../src/game/match/config.ts)

[datalink.ts](../../src/game/combat/datalink.ts) แชร์ตำแหน่งเพื่อนที่ยังบินและเป้าที่เพื่อนตรวจพบให้ทั้งทีม [IFF](../../src/features/flight/iffSymbols.ts) ช่วยแยกฝ่ายบนจอ เป้าที่เห็นผ่านเพื่อนต้องเข้าเรดาร์ของเครื่องผู้ยิงเองจึงล็อกได้

ตรวจด้วย [match.test.ts](../../tests/match.test.ts) และ [datalink.test.ts](../../tests/datalink.test.ts)
