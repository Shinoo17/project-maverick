# โครงสร้างและเวลาในเกม

[สารบัญ](../README.md) · [คำสั่งตรวจงาน](17-quality-and-balance.md)

[App](../../src/app/App.tsx) เลือกระหว่างเมนูร่วม, Studio และ FlightPage ตาม hash ของ URL ส่วน `#/flight` กับ `#/match` ใช้หน้าบินเดียวกัน แต่สร้าง session ใหม่เมื่อสลับเส้นทาง

| ส่วน | หน้าที่ |
|---|---|
| [app](../../src/app/) และ [platform](../../src/platform/) | เส้นทาง การตั้งค่าที่ใช้ร่วมกัน การเก็บข้อมูล และการตรวจ WebGL2 |
| [content](../../src/content/) | เครื่องบิน อาวุธ hitbox แผนที่ โหมด และภารกิจ รวมถึงการตรวจข้อมูล |
| [features](../../src/features/) | หน้าจอ React, เมนูก่อนบินและระหว่างพัก, HUD และ Dev Lab |
| [game](../../src/game/) | แปลงอินพุตเป็นคำสั่ง จำลองการบิน การต่อสู้ บอท และแมตช์ |
| [render](../../src/render/) | โมเดล Three.js กล้อง ฉาก สภาพอากาศ เอฟเฟกต์ และเสียง |

## เส้นทางจากคำสั่งถึงภาพ

1. [FlightPage](../../src/features/flight/FlightPage.tsx) สร้าง [FlightSession](../../src/features/flight/session.ts) เก็บตัวอ่านอินพุตและตัวเลือกของเที่ยวบิน [FlightScene](../../src/render/FlightScene.tsx) สร้าง runtime ตามแผนที่ เครื่อง และ flight core
2. [FlightInput](../../src/game/input/FlightInput.ts) และ [บอท](08-bots.md) สร้าง [PilotCommand](../../src/game/runtime/commands.ts) ก่อนขยับเครื่อง [FixedClock](../../src/game/runtime/clock.ts) จำกัดเวลาต่อเฟรมที่ 0.1 วินาที หรือไม่เกิน 6 tick
3. [GameRuntime](../../src/game/runtime/GameRuntime.ts) เดินโลกที่ 60 Hz การบินแบ่งเป็น 2 ขั้นย่อยที่ 120 Hz ต่อคำสั่ง จากนั้นประมวลผลการต่อสู้และ [กติกาแมตช์](23-match-loop.md) สถานะอยู่ใน [WorldState](../../src/game/state/WorldState.ts)
4. ฉากคำนวณท่าระหว่างสองสถานะเพื่อวาดภาพและเครื่องวัดทุกเฟรม ส่งข้อมูลให้ React ประมาณ 10 ครั้งต่อวินาที และใช้ [เหตุการณ์](../../src/game/runtime/events.ts) สำหรับเสียงและภาพตอบสนอง

## เลือกจุดแก้ระบบบิน

[ตัวเลือก flight core](../../src/game/flight/core.ts) แยกการอัปเดตสถานะออกจากการอ่านค่าบิน หน้าเกมเลือก [arcade](../../src/game/arcadeCore/) เป็นค่าเริ่มต้น ส่วน session ที่ไม่ระบุ core ใช้ [legacy](../../src/game/flight/) เพื่อรองรับข้อมูลเดิม อีกตัวเลือกคือ [new](../../src/game/flightCore/) ใน Dev Lab ตรวจค่า `flightCore` ของ session ก่อนเทียบผลทดสอบกับหน้าเกม
