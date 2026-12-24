# เตรียมโมเดลและไฟล์ประกอบเกม

[สารบัญ](../README.md) · [อาวุธแต่ละลำ](06-hangar.md) · [ที่มาของทรัพยากร](../../THIRD_PARTY_NOTICES.md)

## เปิดโปรเจกต์ที่มีไฟล์พร้อมแล้ว

ถ้ามี dependencies ใน `node_modules/` และไฟล์ด้านล่างครบ ใช้ `npm run dev` ได้เลย ไฟล์ GLB ใน `public/assets/` และตัวถอดรหัสใน `public/basis/` อยู่ใน [.gitignore](../../.gitignore) การ clone ใหม่จึงไม่ได้ไฟล์เหล่านี้มาด้วย

| โฟลเดอร์ | ไฟล์ที่เกมใช้ | วิธีเตรียม |
|---|---|---|
| `public/assets/aircraft/` | `F22_compact.glb`, `SU57_compact.glb` | คัดลอกจาก `model/` ด้วยสคริปต์ |
| `public/basis/` | `basis_transcoder.js`, `basis_transcoder.wasm` | สคริปต์คัดลอกจากแพ็กเกจ Three.js |
| `public/assets/missile/` | `AIM9_compact.glb`, `AIM120_compact.glb` | วางไฟล์แยกในโฟลเดอร์นี้โดยตรง สคริปต์เตรียมเครื่องบินไม่ได้คัดลอกมิสไซล์ |
| [public/andaman](../../public/andaman/) | โมเดลหินและเท็กซ์เจอร์ของ Sea & Islands | ใช้ไฟล์ใน Git รวมทั้ง GLB ผ่าน Git LFS และคงโครงสร้างโฟลเดอร์ไว้ |

## ติดตั้งใหม่

1. เตรียม Node.js 22.12 ขึ้นไป วางไฟล์เครื่องบินสองลำใน `model/` ที่รากโปรเจกต์ และวางไฟล์มิสไซล์ตามตาราง ถ้ามีเพียงสำเนาเครื่องบินใน `public/assets/aircraft/` ให้คัดลอกสองไฟล์นั้นไปเป็นต้นทางใน `model/` ก่อนติดตั้ง
2. รัน `npm ci` จากรากโปรเจกต์ ระบบเรียก [prepare-assets.mjs](../../scripts/prepare-assets.mjs) ใน postinstall ถ้าเจอ ENOENT ที่ `model/` ให้ตรวจชื่อและตัวพิมพ์ใหญ่เล็กของไฟล์ต้นทาง
3. เปิดด้วย `npm run dev` เมื่อต้องเปลี่ยนเครื่องบินต้นทางให้รัน `npm run assets:prepare` อีกครั้ง ทดสอบการเปิด Hangar, Armament และเที่ยวบินทั้งสองลำ

[prepare-andaman.mjs](../../scripts/prepare-andaman.mjs) ใช้เมื่อต้องนำเข้าชุด Andaman Deep Base ใหม่จากเครื่องผู้พัฒนาเท่านั้น สคริปต์สร้างข้อมูลชน [andaman.json](../../src/content/maps/andaman.json) จากหิน LOD1 ด้วย

## โมเดลระหว่างรัน

[assetLoader](../../src/render/aircraft/assetLoader.tsx) ใช้ GLTFLoader, Meshopt และ KTX2 ตรวจการรองรับผ่าน renderer และล้างแคช URL เมื่อสั่งลองใหม่ [ทะเบียนเครื่อง](../../src/content/aircraft/index.ts) กำหนดการหมุนและชิ้นส่วนที่ตัดออก เกมปรับความยาวด้านที่ยาวที่สุดเป็น 18.9 ม. ในฉากบิน ขนาดนี้ใช้กับ [hitbox](../../src/content/hitboxes.ts) ด้วย

- F-22 ตัดชิ้นส่วน MLG Bay Fitting สองชิ้นออก [animationStages](../../src/render/aircraft/animationStages.ts) เตรียมคลิป [ล้อ](../../src/render/aircraft/landingGear.ts) และ [ประตูช่องอาวุธ](../../src/render/aircraft/bayDoors.ts) อ่านสถานะจากเกม
- Su-57 หมุนรอบ Y 90° ตัด `Nozzles_ORIG_backup` และซ่อนชุดที่ไม่ใช้ในภาพตั้งต้น ในเที่ยวบินเก็บชุดล้อทั้งสองไว้สลับ [su57Rig](../../src/render/aircraft/su57Rig.ts) สร้างบานพับผิวบังคับ 8 จุดและจัดแนว [ไอพ่น](../exhaust-effects.md) ตามท่อจริง
- เมื่อเปลี่ยน GLB ตรวจว่า [การรวมเมช](../../src/render/aircraft/mergedFlightModel.ts) ยังเว้นชิ้นส่วนที่ขยับได้ และรันชุดทดสอบ rig กับไฟล์ที่เปลี่ยน
