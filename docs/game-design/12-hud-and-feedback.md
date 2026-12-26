# HUD เสียง และเอฟเฟกต์

[สารบัญ](../README.md) · [การต่อสู้](07-weapons-and-damage.md) · [กราฟิกและการตั้งค่า](20-game-shell.md)

## อ่านหน้าจอบิน

- [เครื่องวัดการบิน](../../src/features/flight/hudPainter.ts) แสดงทิศ ความเร็ว ระดับความสูง แนวขอบฟ้า และท่าบิน เครื่องหมายหัวเครื่องกับทิศที่กำลังเคลื่อนที่อาจแยกจากกันมากใน PSM ค่า [ความเร็วของ Arcade](../../src/game/arcadeCore/readout.ts) บนจอเป็น กม./ชม. จาก ม./วินาที × 3.6
- [WeaponPanel](../../src/features/flight/WeaponPanel.tsx) ใช้ STACK V1 แผงอาวุธเอียงตามเครื่อง แสดงพลังชีวิต ความร้อนปืน มิสไซล์ที่เหลือ และอุปกรณ์ลวง ข้อความ EMPTY หมายถึงของหมด WAIT ให้รอ และ NO LOCK ให้รอการล็อกเป้า ดู [สถานะรายช่อง](../../src/features/flight/weaponSlots.ts)
- [เรดาร์](../../src/features/flight/RadarScope.tsx) แสดงเป้าและข้อมูลจากทีม [RWR](../../src/features/flight/RwrScope.tsx) แสดงทิศภัยคุกคามและระดับเตือน ในแมตช์มีสัญลักษณ์แยกฝ่าย เวลา คะแนน และรายการยิงตก
- [FlightScene](../../src/render/FlightScene.tsx) วาดเครื่องวัดจากท่าบินที่คำนวณระหว่าง tick และส่งข้อมูลให้หน้าจอ React ประมาณ 10 Hz

## เสียงและภาพ

[มิกเซอร์เสียง](../../src/render/audio/mixer.ts) ใช้ร่วมกับ [เสียงเครื่องบิน](../../src/render/audio/flightSound.ts), [เสียงฝนและฟ้าร้อง](../../src/render/audio/weatherSound.ts), [เสียงล็อกเป้า](../../src/render/lockTone.ts) และ [เสียงแมตช์](../../src/render/matchTones.ts) ส่วน [combatEffects](../../src/render/vfx/combatEffects.ts) แสดงผลกระทบจากการยิง การชน และน้ำกระเซ็น ดู [ไอพ่น](../exhaust-effects.md) และ [ไอควบแน่น](../vapor-overhaul-plan.md) สำหรับเอฟเฟกต์ประจำเครื่อง

## เปิดดูแยกด้วย Vite

| ที่อยู่หลัง `npm run dev` | ใช้ตรวจ |
|---|---|
| `/hud-preview.html?t=12&lang=en&radar` | หยุดภาพเครื่องวัดที่วินาที 12 พร้อมเป้าเรดาร์ โดยไม่ต้องจับเมาส์ |
| `/hud-preview.html?layered` | เปรียบเทียบการจัดวางแผงอาวุธ |
| `/vfx-preview.html` | เอฟเฟกต์การรบ |
| `/exhaust-preview.html` | ไอพ่นและการหันท่อ |
| `/vapor-preview.html` | การควบแน่นและความต่างซ้ายขวา |
