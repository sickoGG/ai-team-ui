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
- ผู้เชี่ยวชาญจาก `ai-team --roles` (Scout, Bugs, Tests, Design) แยกการ์ด token, เลนใน timeline และชื่อในแชต สีเดียวกัน = รันผ่าน tool เดียวกัน
- ผลถามไขว้จาก `ai-team --cross`: ตารางว่าใครเจอ ใครตรวจ ผลเป็นยังไง และข้อไหน Claude ต้องตัดสิน
- ปุ่มคัดลอกคำตอบ (ได้ markdown ดิบ)
- จำนวน token ต่อ agent แบบ realtime (อัปเดตทุกขั้นตอนที่ agent ทำเสร็จ) และรวมต่องาน
- ตารางสรุป finding จาก review
- รายการงานแบ่งตามวัน กรองตามสถานะ (ทั้งหมด / กำลังทำ / พัง)
- การ์ด token ของสมาชิกใต้โจทย์ หรือแท่งของสมาชิกใน timeline กระโดดไปคำตอบของคนนั้น, ปุ่มคัดลอกใน code block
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

## ทีมทำงานยังไง

Dashboard นี้ดูงานของคำสั่ง `/ai-team` ใน Claude Code โดย Claude เป็นหัวหน้าและเป็นตัวเดียวที่แก้ไฟล์ ตัวอื่นอ่านแล้วให้ความเห็น

| ป้าย | ใคร | Model | หน้าที่ |
|---|---|---|---|
| C | Claude | Opus | คุมงาน เขียน code รัน test ตรวจ finding และตัดสิน |
| P | Planner | Sonnet | วางแผน |
| H | Hermes | GPT-6 luna (Helix) | ตอบคำถาม ถกกับ Antigravity ตรวจแผนของงานใหญ่ |
| A | Antigravity | Gemini | ตอบคำถาม ถกกับ Hermes |
| S | Scout | DeepSeek V4.1 Flash (Helix) | สำรวจ code ก่อนวางแผน |
| B | Bugs | GPT-6 luna (Helix) | หา logic error, edge case |
| T | Tests | DeepSeek V4.1 Flash (Helix) | หากรณีที่ test ไม่ครอบคลุม |
| D | Design | Antigravity (Gemini) | Security, contract, ความซับซ้อนเกินจำเป็น |

### ขั้นตอนตามชนิดของงาน

| งาน | ขั้นตอน |
|---|---|
| ถามหรือช่วยตัดสินใจ | Hermes กับ Antigravity ตอบแยกกัน → ถกกันไม่เกิน 2 รอบ → Claude ตรวจแล้วสรุป |
| แก้เล็ก (ไฟล์เดียว ไม่กี่บรรทัด) | Claude ทำเอง |
| แก้กลาง | Planner → Claude เขียน → Bugs + Design review → Claude แก้ |
| แก้ใหญ่ (6 ไฟล์ขึ้นไป หรือแตะ DB schema, API contract, auth, payment) | Planner → Hermes ตรวจแผน → Claude เขียน → Bugs + Design + Tests review → Claude แก้ |
| Review อย่างเดียว | Review 1 รอบแล้วรายงาน |

- Project ใหญ่ที่ยังไม่รู้จัก: Scout สำรวจให้ก่อนวางแผน
- ถามไขว้: finding ที่ Claude ยังไม่แน่ใจ จะส่งให้ตัวอื่นที่ไม่ได้เป็นคนเจอตรวจ ถ้าถูกแย้ง คนเจอตอบกลับได้ 1 ครั้ง ข้อที่ยังไม่ลงตัว Claude ตัดสิน
- Review ไม่เกิน 2 รอบ และ Claude เช็กทุก finding กับ code จริงก่อนแก้

### คำสั่ง `ai-team`

ปกติ Claude เรียกให้เอง เรียกจาก terminal (Bash) เองก็ได้:

```
ai-team -o out "คำถาม"                              # ถามทั้ง Hermes และ Antigravity
ai-team --only hermes -o out "คำถาม"                # ถามตัวเดียว (hermes หรือ agy)
ai-team --talk 2 -o out "คำถาม"                     # ให้ถกกัน 1-3 รอบ
ai-team --roles bugs,tests,design -o out -f prompt.txt   # ผู้เชี่ยวชาญ: scout, bugs, tests, design
ai-team --cross points.txt -o out "เป้าหมาย"         # ถามไขว้ บรรทัดละข้อ เช่น bugs>design: app.py:12 - ปัญหา
```

`--in <folder>` เลือก folder ที่ให้อ่าน, `-t <วินาที>` จำกัดเวลาต่อตัว คำตอบอยู่ใน folder ที่ให้กับ `-o`

### เมื่อมีปัญหา

- DeepSeek ใช้ไม่ได้หรือไม่ตอบใน 60% ของเวลาที่ให้: สลับไปใช้ GPT-6 luna เอง และแจ้งใน output
- ถกกันแล้วไม่ลงตัว พัง หรือหมดเวลา: ขึ้น `NEEDS CLAUDE` แล้ว Claude รับไปตัดสิน

### ข้อควรระวัง

- โจทย์และไฟล์ที่ให้ทีมอ่านถูกส่งไปยัง model ภายนอก (Helix, Google) ห้ามใส่ `.env`, key หรือ token
- Hermes ถูกห้ามแก้ไฟล์ด้วย prompt เท่านั้น ส่วน Scout, Bugs และ Tests ไม่มี terminal แต่เครื่องมือไฟล์ยังเขียนได้ ให้เช็ก `git status` หลังเรียก

### เปลี่ยน model

แก้ `~/.config/ai-team/models.conf` (`install.sh` สร้างให้ครั้งแรก และไม่ทับของเดิม) มีผลครั้งถัดไปที่เรียก ไม่ต้องติดตั้งใหม่

```
scout    = ms-foundry-gpt/DeepSeek-V4.1-Flash
bugs     = ms-foundry-gpt/gpt-6-luna high
tests    = ms-foundry-gpt/DeepSeek-V4.1-Flash
fallback = ms-foundry-gpt/gpt-6-luna
```

- รูปแบบ: `ชื่อ = model [ระดับการคิด]` ระดับการคิดใส่หรือไม่ก็ได้ (`none`, `low`, `medium`, `high`, `max`)
- `fallback` ใช้เมื่อ model ของผู้เชี่ยวชาญใช้ไม่ได้ ให้เลือกตัวที่ใช้ได้แน่ๆ
- เพิ่มบรรทัด `hermes = ...` เพื่อเปลี่ยน model ของ Hermes ปกติเฉพาะตอนเรียกผ่าน `ai-team`
- `ai-team --models` แสดงค่าที่ใช้อยู่
- Design กับ Antigravity ใช้ model ที่ตั้งในตัว Antigravity เอง

### ติดตั้งทีม

Dashboard เปิดได้โดยไม่ต้องติดตั้งส่วนนี้ ถ้าจะใช้ `/ai-team` ต้องมี Claude Code กับ CLI `hermes` และ `agy` ที่ login แล้ว จากนั้นรันใน Git Bash:

```
./team/install.sh            # copy ไปที่ home ถ้ามีไฟล์เดิมที่ต่างกันจะสำรองให้ก่อน
./team/install.sh --check    # ดูว่าไฟล์ในเครื่องต่างจาก repo ไหม ไม่แก้อะไร
```

| ใน repo | ติดตั้งไปที่ | หน้าที่ |
|---|---|---|
| `team/skills/ai-team/SKILL.md` | `~/.claude/skills/ai-team/SKILL.md` | กติกาของทีม |
| `team/agents/planner.md` | `~/.claude/agents/planner.md` | Planner |
| `team/bin/ai-team` | `~/.local/bin/ai-team` | เรียกทีมและส่งข้อความระหว่างกัน |
| `team/bin/hermes-ask` | `~/.local/bin/hermes-ask` | เรียก Hermes หนึ่งครั้ง |

- แก้ไฟล์ใน `team/` แล้วรัน `install.sh` ใหม่ ถ้าแก้ไฟล์ที่ home โดยตรง ต้อง copy กลับมาเอง
- `ai-team` ใช้ได้บน Windows ผ่าน Git Bash เท่านั้น (ใช้ `cygpath`)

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
