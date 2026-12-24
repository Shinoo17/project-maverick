# ไอพ่นและท่อปรับทิศแรงขับ

[สารบัญ](README.md) · [เตรียมโมเดล](game-design/13-assets.md) · [ไอควบแน่น](vapor-overhaul-plan.md)

[FlightEffects](../src/render/FlightEffects.tsx) อ่านกำลังเครื่อง สถานะ afterburner และท่าของท่อที่แสดงผลในเฟรมปัจจุบัน [JetExhaust](../src/render/exhaust/JetExhaust.ts) วางเปลวไฟเป็นเมชหลายชั้นติดกับท่อทั้งสองข้าง ใช้ [flameShaders](../src/render/exhaust/flameShaders.ts) วาดผิวเปลว แกนร้อน ลาย shock cells และภายในท่อ

## ปรับรูปทรงและสี

- [profile.ts](../src/render/exhaust/profile.ts) กำหนดตำแหน่งปากท่อในพิกัดโมเดลบินหลังจัดท่า หมุน และปรับขนาดเป็น 18.9 ม. หัวเครื่องชี้ +X หากเปลี่ยนโมเดลให้วัดหลังจัดท่าเฟรมศูนย์แล้ว
- [style.ts](../src/render/exhaust/style.ts) เก็บชุดสีและรูปแบบ `SIM_FX` ใช้ `exhaustStyleOverrides` ปรับรายลำและ `resolveExhaustStyle` รวมค่า ค่าเริ่มต้น `volumePlume: false` จึงใช้เมชสร้างเปลวหลัก ส่วนความสว่างแบบปริมาตรในโพรงท่อ `volumeCavity` เปิดเฉพาะ Su-57
- [HeatHazePass](../src/render/exhaust/heatHaze.ts) วาดค่าหักเหแยก แล้ว [CondensationVolume](../src/render/vapor/CondensationVolume.ts) ใช้ค่านั้นขณะรวมภาพ ต้องเลือก Exhaust ระดับ High และอุปกรณ์ต้องรองรับการวาดลงเท็กซ์เจอร์แบบ float

## จุดยึดกับโมเดล

| ลำ | ตำแหน่งปากท่ออ้างอิง X / Y (ม.) | การเคลื่อนไหว |
|---|---|---|
| F-22 | −7.3654 / −1.0373 | ปากท่อแบน บานท่อซ้ายและขวาใช้มุมจากระบบบินแยกกัน แกนหมุนอยู่หน้าปากท่อ 0.983 ม. |
| Su-57 | −8.22 / −0.6691 | ท่อกลม [su57Rig](../src/render/aircraft/su57Rig.ts) อ่านแกน +Y ในพิกัดของ gimbal และคำนวณตำแหน่งกับรัศมีปากท่อจากน้ำหนัก morph ของกลีบท่อ |

เปิด `/exhaust-preview.html?aircraft=f22&scenario=roll` หรือ `/exhaust-preview.html?aircraft=su57&scenario=cobra` เทียบตอนเปิดและปิด afterburner ตรวจจากด้านข้างว่าเปลวตามปากท่อตลอดช่วงหมุนและเปลี่ยนขนาด พรีวิวกำหนดท่าทดสอบเอง การตรวจพฤติกรรมขณะบินให้ใช้ Playground เพิ่มเติม

ชุดทดสอบ [รูปทรง](../tests/exhaust.test.ts) · [รูปแบบ](../tests/exhaustStyle.test.ts) · [F-22](../tests/f22Rig.test.ts) · [Su-57](../tests/su57Rig.test.ts)
