# ai-team-ui

Dashboard ดูการทำงานของ AI team: Claude Code (ตัวคุมงานและผู้ช่วย), Hermes และ Antigravity

อ่าน log ที่แต่ละ tool เขียนไว้ในเครื่องอยู่แล้ว ไม่แก้ log และ listen เฉพาะ `127.0.0.1`

## ต้องมี

- Python 3.8 ขึ้นไป (ใช้ standard library อย่างเดียว ไม่ต้อง `pip install`)
- Browser

## วิธีรัน

Windows (cmd หรือ PowerShell):

```
.\ai-team-ui.cmd
```

Git Bash, Linux, macOS:

```
./ai-team-ui.sh
```

Browser จะเปิด `http://localhost:8765` ให้เอง หยุดด้วย `Ctrl+C`

| Option | ความหมาย |
|---|---|
| `--port 9000` | เปลี่ยน port |
| `--no-open` | ไม่ต้องเปิด browser |

อยากพิมพ์ `ai-team-ui` จากที่ไหนก็ได้ ให้เพิ่ม folder นี้เข้า `PATH` หรือสร้าง script ใน folder ที่อยู่ใน `PATH` แล้วเรียกไฟล์ข้างบน

## ข้อมูลที่อ่าน

| Tool | ที่อยู่ |
|---|---|
| Claude Code | `~/.claude/projects/` |
| Hermes | `~/AppData/Local/hermes/state.db` (path ของ Windows เท่านั้น) |
| Antigravity | `~/.gemini/antigravity*/` |

Log ของ tool เหล่านี้ไม่มี format ที่รับประกัน ถ้า tool update แล้วข้อมูลบางส่วนอาจหายไป

Dashboard ไม่ส่งข้อมูลออกนอกเครื่อง (ส่วนคำสั่ง `/ai-team` เองส่ง prompt ให้ model ภายนอก)

## Feature

- กราฟ timeline แยกตาม agent และรายการงานพร้อมสถานะ
- งานที่กำลังทำแต่ log เงียบเกิน 3 นาที ขึ้น "เงียบมา N นาที"
- แจ้งเตือนเมื่องานจบ (tab title และ browser Notification ถ้าอนุญาต)
- เลือกดู session ทีมล่าสุด, ทุก session หรือ session ใดก็ได้ตาม project
- ดูย้อนหลัง 24 ชั่วโมง / 7 / 30 / 90 วัน และค้นในโจทย์กับคำตอบสุดท้าย (แสดงไม่เกิน 500 งานล่าสุด)
- แท็บ "บทสนทนา" ในแต่ละงาน: ข้อความที่ Claude ส่งให้สมาชิกและที่ตอบกลับ เรียงตามเวลา เลือกดูทีละคนได้ ถ้าใช้ `ai-team --talk` จะเห็น Hermes กับ Antigravity ตอบกันเองด้วย
- ปุ่มคัดลอกคำตอบ (ได้ markdown ดิบ)
- จำนวน token ต่อ agent และรวมต่องาน
- ตารางสรุป finding จาก review
- รายการงานแบ่งตามวัน กรองตามสถานะ (ทั้งหมด / กำลังทำ / พัง)
- ปุ่มชื่อสมาชิกใต้โจทย์ หรือแท่งของสมาชิกใน timeline กระโดดไปคำตอบของคนนั้น, ปุ่มคัดลอกใน code block
- ธีมตามระบบ / สว่าง / มืด, ย่อ timeline ได้
- URL จำงานที่เลือกและช่วงย้อนหลัง (reload แล้วอยู่ที่เดิม)

| ปุ่ม | ทำอะไร |
|---|---|
| `/` | ไปช่องค้นหา |
| `j` / `k` | งานถัดไป / ก่อนหน้า (ลูกศรใช้ได้เมื่อ focus อยู่ในรายการ) |
| `Esc` | กลับไปงานล่าสุด |

### เรื่อง token

- แสดงเฉพาะจำนวน token ไม่คิดเป็นเงิน
- "เข้า" = input ใหม่รวมที่เขียนลง cache, "cache" = ที่อ่านจาก cache, "ออก" = output
- แต่ละ tool นับไม่เหมือนกัน อย่าเทียบข้าม tool ตรงๆ
- Hermes นับต่อ session จึงแสดงเฉพาะ session ที่มีโจทย์เดียว

### ตาราง finding

คำตอบสุดท้ายของ Claude ต้องมี block นี้ (หนึ่ง JSON ต่อบรรทัด):

````
```ai-team-findings
{"member":"hermes","location":"server.py:120","problem":"...","verdict":"fixed","reason":"..."}
```
````

| Key | ค่า |
|---|---|
| `member` | `hermes`, `agy`, `hermes+agy` |
| `verdict` | `fixed`, `rejected` (ต้องมี `reason`), `open` (รายงานอย่างเดียว ยังไม่แก้) |

Block ว่าง = review แล้วไม่พบอะไร งานเก่าที่ไม่มี block จะไม่มีตาราง

## สำหรับพัฒนา

Front-end ใช้ Preact + htm ที่เก็บไว้ใน repo (`static/vendor/`) ไม่มี build step ไม่ต้องใช้ Node และใช้ได้แบบ offline

| ไฟล์ | หน้าที่ |
|---|---|
| `server.py` | อ่าน log และให้บริการ API กับไฟล์ UI |
| `static/app.js` | state, การ poll, filter, keyboard |
| `static/views.js` | รายการงาน, รายละเอียด, finding |
| `static/timeline.js` | กราฟ timeline |
| `static/format.js`, `static/markdown.js` | จัดรูปข้อความ |

ไฟล์ใหม่ใน `static/` ต้องเพิ่มใน `STATIC` ของ `server.py` ด้วย

Test (standard library อย่างเดียว):

```
python -B -X utf8 -m unittest discover -s tests -v
```
