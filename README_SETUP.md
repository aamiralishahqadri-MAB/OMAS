# OMAS — Netlify Free Starter

یہ نیا، موبائل اور کمپیوٹر دونوں کے لیے Responsive Office Management System starter ہے۔

## Free-plan reality (ضروری)
- Netlify Free میں اس وقت 300 credits/month hard limit ہے؛ Database، compute، bandwidth اور function usage credits استعمال کرتے ہیں۔
- Netlify Database Free tier پر دستیاب ہے، مگر scheduled backup retention 3 دن ہے؛ یہ آپ کی مطلوبہ 30-day daily backup policy کے برابر نہیں۔
- Netlify Scheduled Functions تمام plans پر دستیاب ہیں؛ یہ reminders کے لیے استعمال ہوتے ہیں۔
- Email/WhatsApp کی ترسیل کے لیے بیرونی provider اور اس کی اپنی limits/charges ہو سکتی ہیں۔
- اس لیے چھوٹے pilot کے لیے Free ممکن ہے، مگر بڑی ٹیم یا حساس/اہم data کے لیے پہلے usage، backup اور restore test ضروری ہے۔

## 1. Netlify میں نیا project
1. اس ZIP کو extract کریں۔
2. Netlify میں New project / Add new project منتخب کریں۔
3. GitHub repository connect کریں، یا Netlify Drop سے صرف static HTML deploy نہ کریں؛ مکمل functions/database project کو GitHub کے ذریعے deploy کرنا بہتر ہے۔
4. Repository root میں یہی files رہیں: `netlify.toml`, `package.json`, `public/`, `netlify/`.
5. Build command `npm run build` اور Publish directory `public` رکھیں۔

## 2. Database بنائیں
1. Netlify project کھولیں۔
2. Data & Storage → Database → Create database منتخب کریں۔
3. Database کو project کے ساتھ provision کریں۔
4. Netlify CLI install کرکے project link کریں:
   `npm install`
   `npx netlify login`
   `npx netlify link`
   `npx netlify dev`
5. Netlify Database migrations کو project deployment کے ساتھ apply ہونا چاہیے۔ اگر آپ کے project میں migration auto-run نہیں ہوتی تو Netlify Database documentation/CLI کے مطابق init/migrate command چلائیں۔ Migration فائل: `netlify/database/migrations/001_initial.sql`.

## 3. First Super Admin (one-time)
1. Netlify Project configuration → Environment variables میں `OMAS_BOOTSTRAP_SECRET` شامل کریں، کم از کم 32 random characters۔
2. Deploy کریں۔
3. پہلی بار یہ API request بھیجیں (Postman/REST client):
   POST `https://YOUR-SITE.netlify.app/api/bootstrap`
   JSON body:
   {
     "secret":"YOUR_BOOTSTRAP_SECRET",
     "employee_code":"ADMIN001",
     "full_name_en":"System Administrator",
     "full_name_ur":"سسٹم ایڈمنسٹریٹر",
     "email":"admin@example.com",
     "password":"Use-A-Long-Unique-Password"
   }
4. کامیابی کے بعد Environment variables سے `OMAS_BOOTSTRAP_SECRET` ہٹا دیں اور دوبارہ deploy کریں۔ Bootstrap صرف خالی users table پر چلتا ہے۔

## 4. استعمال
1. Admin login کریں۔
2. Departments بنائیں۔
3. Users بنائیں اور ہر فرد کو Department/Role دیں۔
4. Tasks بنائیں، ذمہ دار فرد، deadline اور approval role منتخب کریں۔
5. Assigned users اپنے کام کی progress اور status update کریں۔
6. Reports میں department-wise totals، completed، overdue اور average progress دیکھیں۔
7. Follow-up dates tasks میں محفوظ ہوتی ہیں؛ daily scheduled function due-soon task reminders کو In-App notification میں ڈالتا ہے۔

## 5. Email / WhatsApp
- Email کے لیے `RESEND_API_KEY` اور `REMINDER_FROM` Netlify environment variables میں شامل کریں۔ Email delivery صرف queued `channel='email'` notification کے لیے موجود ہے؛ provider account/domain verification لازمی ہے۔
- WhatsApp کے لیے Meta WhatsApp Business Cloud API، verified sender، recipient opt-in اور approved message template درکار ہیں۔ اس starter میں WhatsApp auto-send جان بوجھ کر فعال نہیں کیا گیا؛ credentials اور template policy کے بغیر اسے محفوظ طریقے سے on نہیں کیا جا سکتا۔
- Secrets کبھی `public/` یا frontend JavaScript میں نہ رکھیں۔

## 6. Daily backup
Netlify Database Free tier scheduled backup retention currently 3 days (on-schedule) and last published deploy backup only. اگر لازمی روزانہ long-term backup درکار ہے تو encrypted export کو کسی الگ storage/account میں محفوظ کرنے والا backup job اور restore test شامل کریں۔ Free limits کے اندر external storage/egress کی دستیابی کی تصدیق کریں؛ صرف scheduled function کو backup کہنا کافی نہیں۔

## 7. Security / scope
- Browser database سے براہِ راست connect نہیں کرتا؛ ہر query Netlify Function میں server-side چلتی ہے۔
- Roles اور department-scope checks API میں ہیں۔ Production rollout سے پہلے ہر role کے لیے الگ test accounts بنائیں اور authorization tests کریں۔
- یہ MVP starter ہے، مکمل audited enterprise release نہیں۔ Approval decision UI، multi-level department tree inheritance، full CSV/PDF exports، file attachments، WhatsApp delivery، detailed daily/weekly/monthly scorecards، password reset, MFA, rate limiting اور full backup automation اگلے مرحلے میں شامل ہونے چاہئیں۔
- Public launch سے پہلے security review، HTTPS، strong passwords، access tests اور backup restore test لازمی ہیں۔
<!-- Netlify deployment refresh 2 -->


## 8. Meeting PDFs (Netlify Blobs)
- Meeting PDF uploads are stored in the site-wide Netlify Blobs store named `omas-meeting-documents`; metadata is recorded in the existing `meeting_documents` database table.
- Only authenticated administrators, department heads and supervisors can list/upload/download meeting PDFs. The API checks the meeting's department before serving a file; do not expose Blob keys as public URLs.
- Current upload limit is 4 MB per PDF because Netlify synchronous Functions have a 6 MB buffered request/response limit and binary payload encoding adds overhead. Larger files need a direct-to-object-storage upload design.
- PDF text extraction/OCR is not yet enabled. Uploaded documents remain marked `pending` until the separate OCR/review workflow is implemented.
- Keep sensitive documents access-restricted. Netlify Blobs does not provide application-level per-user permissions by itself; the authenticated API is the access gate.
