# Org Chart Planner

## โครงสร้างไฟล์
- `index.html` — โครงหน้าเว็บ
- `style.css` — หน้าตา (CSS)
- `app.js` — โค้ดทั้งหมด (Org Chart, แผนผังคลังสินค้า, สร้างทีม, Firebase, ส่งออก Excel)
- `data/employees.js` — รายชื่อพนักงานต้นฉบับ
- `images/emp/<id>.jpg` — รูปพนักงาน (ชื่อไฟล์ = id ในไฟล์ employees.js)
- `images/floor/` — แปลนชั้น (`fN-plan.png`) และภาพจำลองคลัง (`fN-render.webp`)

## การใช้งาน
เปิดผ่านเว็บเท่านั้น (GitHub Pages) — ดับเบิลคลิก index.html จากเครื่องโดยตรงจะไม่ทำงาน
เพราะ app.js เป็น JavaScript module

ทดสอบในเครื่อง: เปิด Terminal ในโฟลเดอร์นี้แล้วรัน `python -m http.server` จากนั้นเข้า http://localhost:8000

## เปลี่ยนรูปพนักงาน
วางไฟล์ JPG ทับใน `images/emp/` โดยใช้ชื่อเดิม (แนะนำขนาดไม่เกิน 200px)
