# Campaign และ Operation First Light

[สารบัญ](../README.md) · [ข้อมูลภารกิจ](../../src/content/campaign/firstOperation.ts) · [หน้าสรุปภารกิจ](../../src/features/campaign/MissionBriefing.tsx)

กด **M → 1** จาก Home หรือเปิด `#/campaign` เพื่อดูแผนที่ เลือกภารกิจ และอ่านเป้าหมาย ปุ่ม Launch และ Replay ยังปิดอยู่ แม้บางภารกิจจะแสดงว่า Available

| รหัส | ภารกิจ | ต้องผ่าน | สถานะในข้อมูล |
|---|---|---|---|
| M01 | Border Patrol | — | ready |
| M02 | Forward Radar Site | M01 | planned |
| M03 | Forward Airbase | M02 | planned |
| M04 | Tanker Escort | M02 | planned |
| M05 | Main Airbase | M03 และ M04 | planned |
| M06 | Capital Airspace | M05 | ready |

[missionStatus.ts](../../src/content/campaign/missionStatus.ts) ตรวจตามลำดับ Planned, Complete, Available, Locked เมื่อยังไม่มีประวัติ M01 จึงเป็น Available ส่วน M06 ยัง Locked เพราะต้องผ่าน M05 ก่อน M02, M03 และ M05 ต้องมีระบบโจมตีเป้าภาคพื้น (D16) ส่วน M04 ต้องมีเครื่องเติมน้ำมันที่บินตามเส้นทาง

[campaignProgress.ts](../../src/platform/campaignProgress.ts) อ่าน `maverick.campaign` เวอร์ชัน 1 จาก localStorage แยกตาม operation และ mission ID มีวันที่ผ่านครั้งแรกใน `firstClearedAt` ยังไม่มีการบันทึกผลจากการเล่นภารกิจ
