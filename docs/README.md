# คู่มือ Project Maverick

ตรวจเทียบกับโค้ดวันที่ 24 ธันวาคม 2026 · [ติดตั้งและเปิดเกม](../README.md) · [แผนพัฒนา](../MASTER_PLAN.md)

เริ่มที่หน้า Home กด **M → 4** เพื่อฝึกบิน หรือ **M → 2** เพื่อตั้งค่า Team Deathmatch กับบอท ถ้าเพิ่งเปิดเกมครั้งแรก กด **Enter** ที่ Home จะเข้าหน้าเตรียมแมตช์ 1v1 บน Saltwind Range ด้วย F-22

| ต้องการทำอะไร | อ่านที่นี่ |
|---|---|
| บังคับเครื่อง ใช้ PSM เปลี่ยนกล้อง ยิงอาวุธ | [ปุ่มและการบิน](flight-control-port.md) |
| เลือกเครื่อง ดูสมรรถนะและอาวุธ | [Hangar และ Armament](game-design/06-hangar.md) |
| ฝึกบินผ่านวงแหวน ตั้งเป้าซ้อม หรือดูข้อมูลการบิน | [Playground และ Dev Lab](game-design/10-playground.md) |
| บินขึ้นและลงจอด | [รันเวย์และเกณฑ์แตะพื้น](game-design/24-takeoff-landing.md) |
| เลือกสนาม เปลี่ยนอากาศ ตรวจการชน | [แผนที่และสภาพแวดล้อม](game-design/22-environment-and-maps.md) · [เครื่องมือสร้าง Alpine Island](../scripts/alpine-island/README.md) · [คู่มือและไฟล์ต้นฉบับของเกาะ](alpine-island/README.md) |
| ตั้งทีมและดูวิธีนับคะแนน | [PVE](game-design/09-offline.md) · [วงจรแมตช์](game-design/23-match-loop.md) |
| ฝึกล็อกเป้า ยิง และหลบอาวุธ | [การต่อสู้](game-design/07-weapons-and-damage.md) · [พฤติกรรมบอท](game-design/08-bots.md) |
| เข้าเมนู เปลี่ยนภาษา ตรวจข้อมูลที่บันทึก | [หน้าจอและการตั้งค่า](game-design/20-game-shell.md) · [สถานะ Campaign](game-design/21-campaign.md) |

## สำหรับผู้พัฒนา

- [โครงสร้างและเวลาในเกม](game-design/01-architecture.md) · [โมเดลและไฟล์ที่ต้องเตรียม](game-design/13-assets.md)
- [HUD เสียง และเอฟเฟกต์](game-design/12-hud-and-feedback.md) · [ไอควบแน่น](vapor-overhaul-plan.md) · [ไอพ่น](exhaust-effects.md)
- [คำสั่งตรวจงานและชุดทดสอบ](game-design/17-quality-and-balance.md)

เกมรองรับผู้เล่นคนเดียวบนเบราว์เซอร์เดสก์ท็อป โหมดทีมใช้บอท ส่วน Campaign เปิดดูข้อมูลภารกิจได้ แต่ยังเริ่มภารกิจไม่ได้
