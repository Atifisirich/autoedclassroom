# Admin guide — for the principal, COO or school admin

This guide covers what you can do in AutoEd Classroom without a developer, and the few things that still need the AutoEd founder.
Everything below is under **Settings and roles** and the **Admin** menu (visible to the principal and admin roles). Demo logins are
shared separately; this guide refers to roles only.

## Who sees what

| Menu | Principal | Admin | Coordinator | Others |
|---|---|---|---|---|
| Settings and roles | Yes | Yes | No | No |
| Consent records | Yes | Yes | Yes | No |
| AI cost and billing | Yes | Yes | No | No |
| Privacy and access log | Yes | Yes | No | Parents see their own child's log |
| Inspection file | Yes | Yes | No | No |
| Principal desk, Group view | Yes | Yes | No | No |

## 1. Switch the module on for a campus

1. Sign in as principal or admin. If you run several campuses, choose the campus at the top of the Settings page. Each campus has its own settings.
2. Settings and roles -> **AutoEd Classroom on this campus** -> tick **Switched on** -> Save.
3. When it is off, no class can be started on that campus and no AI cost is incurred. Nothing is deleted. Switching it off again is safe.
4. A class can only start if the module is on, the person starting has the mentor (or coordinator/principal/admin) role, and the lesson is checked.

Before switching on for real children, check the list in section 12.

## 2. Plans and pricing

| Plan / add-on | Price | What it is |
|---|---|---|
| Co-Teacher | Rs 149 per student per month | The AI teaches with the mentor on the classroom board: lessons, quick checks, worksheets |
| Classroom AI | Rs 299 per student per month | Co-Teacher plus student devices, personal skill maps, online exams and the agent desks |
| Home Tutor | Rs 299 per student per month | The AI tutor at home for a child, on the parent's device; needs the parent's consent |
| Photoreal avatar | Rs 5,000 per classroom | A lifelike teacher video. **Not built yet**: it is a switch and a bill line only |
| Olympiad track | Rs 99 per student (in code) | Exists as an add-on in billing; no product behind it yet. Do not offer it |

How billing works (AI cost and billing page, "AutoEd bill for <month>"): for every campus that is switched on, it counts the students in
active classrooms and multiplies by that campus's per-student price, then adds active add-ons. The page also checks that the parts add up to the total.

**Known problem (fix before invoicing):** choosing a plan in Settings is meant to set the price, but the database function that saves
settings currently ignores the price field. Every campus is billed at the stored default (Rs 299) whatever plan is chosen. For a
Co-Teacher campus the bill will read Rs 299 instead of Rs 149 until this is fixed. Ask the founder to correct it, or check the bill by hand.

## 3. Roles and how to grant them

Eight roles. Open Settings and roles -> **Give someone a role**.

| Role | What the person can do | Needs |
|---|---|---|
| School admin | Set up campuses, plans, roles and billing | |
| Principal | See every desk, approve agent proposals, sign report cards | |
| Coordinator | Read daily class reports, approve lesson plans, follow syllabus pace, set exams | |
| Lesson reviewer | Check AI-drafted lessons. Only a reviewer (or admin) can mark a lesson "checked". Usually a subject teacher. Cannot see student data | |
| Class mentor | Run a class with the AI, verify marks, write report-card remarks | A class (section) |
| Counsellor | See private wellbeing flags. Nobody else can; the principal and admin see only anonymised counts | |
| Student | Join live class, worksheets, tutor, exams on their own device | A student |
| Parent | See their own child's day, progress and data; give or withdraw consent | A student |

Steps:
1. The person must already have an AutoEd login (the system looks up their login email). If not, you will see "No AutoEd login found". Create the login in AutoEd first.
2. Enter their email, choose the role, and choose the class (for a mentor) or the student (for student/parent).
3. Press Give role. They get access immediately.
4. To remove access: "Who has access" list -> Remove. They lose access at once. Granting and revoking are written to the access log.

Tips: give each mentor only their own class. A person can hold several roles; they choose "Acting as" on the home page. Review the list at the
start of every term and remove people who have left.

## 4. Camera modes and consent

The camera is **off by default**. Settings -> **Camera** offers four modes:

| Mode | What happens | Consent needed |
|---|---|---|
| Off | No camera used anywhere | None |
| Attendance and exams only | Marks attendance and takes small exam snapshots | Per child, for each use |
| Row-level attention | Estimates how attentive each row is; no child identified | Parents informed, consent recorded |
| Per-student attention | Per-child attention for learning support only, never ranking or discipline | Per child, verifiable parent consent |

**Be clear with parents and inspectors about what is built:** today only **exam snapshots** actually use a camera (a small thumbnail, stored
only if the exam has snapshots switched on and the campus mode is not Off). The attendance and attention modes are settings and consent
records with no camera feature behind them yet. Leave the mode Off unless you are using online exams with snapshots.

Consent records (Admin -> Consent records): choose the class, tick consent per child and purpose (Classroom AI, three camera uses, exam
camera, Home Tutor, parent WhatsApp), and record the source (paper form, parent app, phone call). Withdrawal is also recorded here and the
feature stops for that child at once. The page lists children missing consent for what the campus has switched on. Collect paper forms first, then tick here.

## 5. Lesson review workflow

Only a **checked** lesson can ever be taught.

| Stage | Who | What |
|---|---|---|
| Draft | Reviewer, coordinator, principal, admin | Created by the AI (Lesson studio -> new lesson) or written by hand. The automatic checks must pass before it can go further. |
| In review | Same people can submit | Waiting for a subject teacher. |
| Checked | **Reviewer or admin only** | Approved. The checker's name and the time are recorded. The class desk now lists it. |
| Back to draft | Reviewer rejects with a note | The author fixes it. |
| Retired | Reviewer, admin, coordinator, principal | Withdrawn from teaching. |

If anyone edits a checked lesson, it goes back to draft with a new version number and must be checked again. A mentor who sees a wrong AI
statement in class presses "Flag a wrong AI statement"; reviewers and coordinators see these flags and resolve them. The inspection file
lists every checked lesson with who checked it and when.

Placeholders: lessons made by the built-in template contain text such as "[Reviewer: ...]". The reviewer must replace all of these before approving.

## 6. Cost limits and alerts

Settings -> **AI spending limits**:
- **Monthly AI limit for this campus** (default Rs 7,500). When the month's AI spend reaches it, paid AI features pause. Classes carry on using the built-in engine and the device voice. It resets on the 1st.
- **Daily alert** (default Rs 350). Days above it are marked on the cost page. It does not send an email or message today, so look at the page. The Settings label says "per classroom" but the cost page compares it with the whole campus total for the day; treat it as a campus figure.

The **AI cost and billing** page shows the month's total against the limit, cost by feature and by AI service, cost per classroom and per student, and day by day.
The AI cost target is well under Rs 30 per student per month. This is a **target to be measured**, not a result: with no AI keys the spend is Rs 0 because everything runs on built-in rules, so real figures only appear once keys are switched on and classes run.

## 7. Billing

AI cost and billing -> **AutoEd bill for <month>**: lines per campus (plan, number of students, price, amount), add-on lines, and a total.
**Manage add-ons** switches Home Tutor, Photoreal avatar and Olympiad track on or off (per student or per classroom). See the known pricing problem in section 2.
The page is for checking; AutoEd invoices separately.

## 8. DPDP console: privacy and access log

Admin -> **Privacy and access log** (principal/admin).
- **Parents' requests:** a parent (or you, for them) can ask to export or delete a child's data. Requests appear in a list. To handle one, choose Approve or Reject.
  - Export: downloads a data file (JSON) with what Classroom holds about the child: counts, notes text, marks, skills, exam marks, consents. Hand it to the parent; keep it safe.
  - Delete: type the confirmation, then approve. It permanently removes notes, worksheet answers and marks, exam answers, skill map and practice history, tutor conversations, mood check-ins, wellbeing flags, behaviour notes, parent messages and preferences. The audit entry for the deletion and the request itself are kept, as the law expects. It cannot be undone. Classroom data only: AutoEd's own student record, attendance and fees are not touched.
- **Access log:** who (login and role) did what (read, write, export, grant, delete) to which child and when. Filter by child. Parents can see the log for their own child.
- **Export one child's data:** pick a child and press Download data file. The download is recorded in the access log.
- A plain-language explanation of what the Act expects is on the same page, for staff.

DPDP basics to keep: children's data needs verifiable parental consent; do not use it for advertising; keep it only as long as needed; answer
parent requests promptly. Nothing in the software replaces a lawyer's review and a privacy notice that names the AI vendors you switch on.

## 9. Inspection mode

Admin -> **Inspection file** -> **Prepare inspection file**. One click gathers, from live data: staff and roles; syllabus coverage per class and
subject (topics taught against topics in the syllabus); assessments held and how many sat; lesson checking (title, version, who checked, when);
safety and consent (camera mode, consents recorded, access-log entries, open "wrong statement" flags); and a statement of AI usage policy
(only teacher-checked lessons are taught, AI answers cite the lesson or are flagged, a human mentor is present in every class, student data
stays in India (Mumbai region) and is not used for advertising or sold). Press Print / Save as PDF, or download the data file. Each preparation is written to the access
log. Before showing an inspector, read the statement and confirm each line is true for your campus (especially the data-location line, see section 10).

## 10. Enabling real AI providers

Out of the box there are **no AI keys**: lesson drafts use a template, tutor answers are searched from the lesson text, marking is by rules,
the voice is the device's voice. Switching on keys improves drafting, tutor answers, photographed problems, note tidy-up and voice.

Steps (the AutoEd founder or whoever manages the Supabase project):
1. In the Supabase dashboard open the project -> Edge Functions -> Secrets (or use `supabase secrets set NAME=value`). Add any of:

| Secret name | For | Used for |
|---|---|---|
| `GEMINI_API_KEY` (also accepted: `GOOGLE_API_KEY`) | Google Gemini | Fast tasks: tutor, doubts, note tidy, handwriting/photo reading |
| `ANTHROPIC_API_KEY` | Claude | Careful tasks: lesson drafting |
| `SARVAM_API_KEY` | Sarvam | Natural Indian-language teaching voice |

Never put these keys in the web app, in email or in chat. They live only as function secrets.
2. In Settings -> **AI services** choose per campus: **Lesson drafting and tutor answers** = Automatic (uses whichever key exists; Claude first for lessons, Gemini first for tutor), or Gemini, or Claude, or Built-in only. **Teaching voice** = Sarvam (otherwise the device voice). **Reading handwriting** = Automatic (uses a vision model if a key is set) or On the device. **Teacher avatar** = 3D (free). These are saved in the campus `providers` setting.
3. Set a **monthly AI limit** first (section 6). With keys on, check the cost page after the first week.
4. Test on one class: draft a lesson, ask the tutor a question, play a lesson with the Sarvam voice.

Notes: the tutor and the lesson drafter also stop calling the AI when the campus passes its monthly limit and quietly use the built-in
engine. When a key is on, the text of requests (for example a student's tutor question or a lesson topic, and a photographed problem) is sent
to that vendor. The vendors' servers are not in India, so mention this in the school's privacy notice and only switch it on after you are
comfortable. The "marking" step is not AI-assisted yet even when keys are on.

## 11. Adding a new school or campus, and loading a different syllabus

> Classrooms (the board codes, e.g. 6A) are now created and edited in **Settings → Classrooms** (admin or principal). No SQL is needed for that step.

Classroom reads schools, campuses, sections and students from AutoEd's own records. So, to add a campus:
1. Create the school group, campus (branch), classes (sections) and students in AutoEd as you normally do.
2. Give an admin or principal login the **admin** or **principal** role for that school (the AutoEd founder does this the first time, because roles are granted by someone who already has one).
3. Settings -> pick the campus -> Switched on, plan, camera mode, limits. Saving creates the campus's Classroom settings.
4. **Classrooms are not created from the screen.** Each class that will use a board needs one row in `classroom.classrooms` (school, campus, the AutoEd section, a label such as "8B", grade, board, room name, and a unique board code). This is a one-time setup done by the founder in the Supabase SQL editor; there is no screen for it yet. Until the row exists the class does not appear on the Class desk.
5. Grant mentors (with their class), reviewers, coordinators, counsellor; collect consents; check lessons; do a rehearsal (see MENTOR_GUIDE.md).

**Loading a different syllabus.** The shared syllabus is loaded from a file in `supabase/seed/syllabus.json`. Today it contains CBSE
Mathematics and Science for Classes 6 to 10, syllabus year 2026-27, and the file itself says the chapter lists must be confirmed against the
school's prescribed textbooks before release. To add another board (for example Cambridge) or subject:
1. Make a new file in the same shape: a list of blocks, each with board, grade, subject, and chapters containing topics with skills and prerequisites (topic names).
2. The loader (`load_syllabus`, admin/principal only) adds shared (all-school) syllabus entries and **skips** any block whose board, grade and subject already exist, so it is safe to run again. It cannot edit or delete an existing block; to change one, ask the founder.
3. Run the seed/loader signed in as a real admin. The founder does this.
4. Lessons are then drafted against the new topics. Lessons for the new board must still be checked by a subject teacher.

## 12. Before you switch on for real children: checklist

- [ ] Campus settings saved; camera mode Off unless using exam snapshots.
- [ ] Roles granted; no demo logins left on a real school.
- [ ] Consent for "Classroom AI" recorded for each child who will use a device.
- [ ] At least one lesson checked by a subject teacher for the first class.
- [ ] Classroom rows created, each board has its code, the board device tested.
- [ ] A rehearsal with board, mentor phone and two tablets, including a Wi-Fi drop.
- [ ] Monthly AI limit set; privacy notice updated to match the AI vendors in use.
- [ ] Billing price confirmed (see section 2).
- [ ] Nightly agent schedule enabled, or someone assigned to press Run each evening (see AGENTS.md).
