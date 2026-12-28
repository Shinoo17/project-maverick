# เกาะฐานทัพแอลป์ (Three.js r185, WebGLRenderer)

เปิดดู: `npx serve .` แล้วเข้า `index.html` (เปิดด้วย file:// ไม่ได้ เพราะใช้ ES module + fetch)

## ใช้ในเกม
```js
renderer.shadowMap.enabled = true;
const island = await createIsland(renderer, { assets: '/island/assets/', quality: 'high', time: 8.2 });
scene.add(island.group);

// ทุกเฟรม (หลังอัปเดตกล้อง)
island.update(camera, dt);

// ฟิสิกส์
const ground = island.getHeight(x, z);        // เมตร รวมผิวน้ำ, CPU ล้วน เรียกได้ถี่
const n = island.getNormal(x, z);
if (jet.position.y < ground) crash();

// จุดเกิด: u = ตามแนวรันเวย์ (-1600..1600), v = ขวาง
island.runwayToWorld(-1500, 0, jet.position);

// ให้เครื่องบินอยู่ในหมอก + เงาภูเขาเดียวกับเกาะ
island.atmosphere(jetMaterial);               // MeshStandard/Lambert/Phong
```
คำสั่งอื่น: `setTime(ชั่วโมง)`, `setSnowLine(m)`, `setHaze(k)`, `setQuality('low'|'medium'|'high')`, `setDishMotion(bool)`, `isWater(x,z)`
ตำแหน่งสำคัญอยู่ใน `LAYOUT` ใน island.js (runway, dish, lake, peak, harbour, village, roads)

## ข้อควรรู้
- หน่วยเป็นเมตร, +X ตะวันออก, +Z ใต้, y = 0 คือระดับน้ำทะเล, group ต้องอยู่ที่จุดกำเนิดและไม่หมุน
- `getHeight` ไม่รวมอาคารและจาน ต้องทำ collider แยก (จานรัศมี 325 m แกนหมุนสูงจากลาน ~298 m)
- เงาจาก shadow map ครอบเฉพาะฐานทัพ + จาน และไม่อัปเดตทุกเฟรม เงาของเครื่องบินควรใช้ไฟ/blob shadow แยก
- camera.far แนะนำ 200000; ปรับ camera.near ตามความสูงเหนือพื้นแบบใน index.html เพื่อลด z-fighting
- shader แก้ผ่าน onBeforeCompile จึงใช้กับ WebGPURenderer ไม่ได้ และถ้าอัปเวอร์ชัน three ให้ดู warning `[island]` ใน console

## ไฟล์
- `assets/height.png` 2048² 16-bit greyscale, เมตร = ค่า/16 - 128 (นำเข้า Blender/Unity/Unreal ได้)
- `assets/masks.webp` R = AO, G = ทางน้ำ, B = ความหนาแน่นป่า; `roads.png` = ระยะถึงถนน (ค่า/2 เมตร)
- `generator/` ตัวสร้างเกาะ: `g++ -O3 -march=native -ffast-math -fopenmp terrain.cpp -o terrain && ./terrain 15 1.05 && python3 post.py && python3 tex.py`
  (ต้องมี numpy, scipy, opencv-python; เขียนผลไปที่ `../site/assets/`; ปรับแนวเขาที่ตาราง P/Q/R; ถ้ายอด/หมู่บ้าน/ท่าเรือ/ถนนขยับ คัดค่าจาก meta.json ไปใส่ LAYOUT)
