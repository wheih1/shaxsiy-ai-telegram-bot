# 🤖 Shaxsiy AI Yordamchi — 24/7 Serverless Telegram Bot + Notion + PC Bridge

![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-24%2F7_Serverless-F38020?logo=cloudflare&logoColor=white)
![Durable Objects](https://img.shields.io/badge/Durable_Objects-Zero--Port_PC_Bridge-F6821F?logo=cloudflare&logoColor=white)
![Gemini AI](https://img.shields.io/badge/Google_Gemini-Voice_%7C_Vision_%7C_25_Tools-4285F4?logo=google&logoColor=white)
![Notion API](https://img.shields.io/badge/Notion-OAuth_2.0_%26_CRM-000000?logo=notion&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-22c55e)

> **🇺🇸 English Summary:** A 24/7 serverless personal AI Telegram assistant running entirely on Cloudflare Workers (free tier) with **Google Gemini Multimodal Function Calling (25 tools)**, **two-way Notion OAuth 2.0 & Database/CRM integration**, **5-minute Cron calendar reminders & daily morning briefings**, and a **zero-open-port hybrid Windows PC Bridge** powered by Cloudflare **Durable Objects (`PcBridgeDO`)** that lets you search, read (`.pptx`, `.docx`, `.md`, `.txt`), download/upload files, monitor hardware, take live screenshots, or put your PC to sleep directly from Telegram.

![Shaxsiy AI Yordamchi — Asosiy ko'rinish](docs/screenshots/1-asosiy-muqova.jpg)

---

## ✨ Nega bu loyiha foydali? (Asosiy g'oya)

Ko'pchilik Telegram AI botlari kompyuter o'chishi bilan to'xtab qoladi yoki kompyuterga tashqaridan port ochishni (VPN / ngrok / statik IP) talab qiladi. Ushbu loyiha **bulut va mahalliy kompyuterning gibrid arxitekturasini** hech qanday pullik serverlarsiz birlashtiradi:

1. **24/7 Bulutli Rejim (Kompyuter o'chiq bo'lganda ham):**
   - **Matn, Ovoz (`voice`), Rasm va PDF tahlili:** Gemini Multimodal orqali ovozli topshiriqlarni tinglaydi, rasm/skrinshot va PDF hujjatlarni o'qib konspekt qiladi.
   - **To'liq Notion Integratsiyasi (OAuth 2.0 + Auto-Refresh):** Har qanday Notion jadvalining (`database`) sxemasini o'zi o'qib yangi qator qo'shadi/yangilaydi (xarajatlar, CRM, vazifalar), yangi sahifa ochadi va `To-Do` bandlarini belgilaydi.
   - **Aqlli Kalendar & Ertalabki Brifing:** Har **5 daqiqada** (`*/5 * * * *`) kalendarni tekshirib, uchrashuvdan 10 daqiqa oldin push-eslatma va har kuni ertalab soat **07:30 da** kunlik rejalar brifingini yuboradi.
   - **Tezkor Parallel Web Qidiruv:** DuckDuckGo Lite, Wikipedia (`uz`/`ru`/`en`) va Google News RSS manbalaridan bir vaqtda ma'lumot qidiradi hamda URL maqolalarni o'qiydi.
2. **Gibrid Kompyuter Ko'prigi (Kompyuter yoniq payti — tashqi port ochmasdan!):**
   - Windows kompyuterdagi `pc-bridge.ps1` agenti faqat **chiquvchi HTTPS Long-Polling** orqali Cloudflare **Durable Object (`PcBridgeDO`)** navbatiga ulanadi (~0.1s kechikish).
   - Telefondan turib ruxsat berilgan papkalardagi (`D:\N` va `Desktop\Slaydlar`) fayllarni qidirish, `.pptx` slayd va `.docx` hujjatlarning **ichki matnini ZIP/XML orqali bevosita o'qish**, faylni Telegram'ga oldirish (48 MB gacha) yoki Telegram'dan yuborilgan faylni kompyuterga saqlash mumkin.
   - Kompyuter CPU/RAM/disk/batareya holatini ko'rish, jonli skrinshot olish va kompyuterni masofadan `Sleep` rejimiga o'tkazish imkoniyati bor.

---

## 🖼️ Vizual Galereya

| Notion CRM & PDF Tahlili | Kalendar & Kunlik Brifing |
| :---: | :---: |
| ![Notion integratsiyasi](docs/screenshots/2-notion-crm-integratsiya.jpg) | ![Kalendar va eslatmalar](docs/screenshots/3-kalendar-va-eslatmalar.jpg) |
| **Cloud ↔ Kompyuter Gibrid Ko'prigi** | **Serverless Arxitektura va `/holat`** |
| ![Kompyuter ko'prigi](docs/screenshots/4-fayl-va-kompyuter-koprigi.jpg) | ![Kod va arxitektura](docs/screenshots/5-kod-va-arxitektura.jpg) |

---

## 🏗️ Tizim Arxitekturasi

```mermaid
flowchart LR
    Phone["📱 Telegram (Matn, Ovoz, Rasm, PDF)"] -- "Webhook (SHA-256 Secret)" --> Worker["☁️ Cloudflare Worker (24/7)"]
    Worker <--> KV["🗄️ Cloudflare KV (BOT_KV)\n14 kunlik suhbat xotirasi + OAuth tokenlar"]
    Worker <--> Gemini["🧠 Google Gemini (Flash / Pro)\n25 ta Function Calling quroli"]
    Worker <--> Notion["📓 Notion REST API & OAuth 2.0\nSahifalar, CRM Jadvallar, Kalendar"]
    Cron["⏰ Cron Trigger (*/5 * * * *)"] --> Worker
    Worker <--> DO["⚡ Durable Object (PcBridgeDO)\nLong-Poll buyruqlar navbati"]
    PC["💻 Windows PC (pc-bridge.ps1)\nQat'iy Sandbox: Ishchi papka + Slaydlar"] -- "HTTPS Outbound Long-Poll\n(Tashqi port ochilmaydi)" --> DO
```

---

## 🛠️ AI Agentning 25 ta Quroli (Function Calling)

| Yo'nalish | Qurol nomi | Vazifasi |
| :--- | :--- | :--- |
| **Notion (9 ta)** | `notion_search` | Sahifa va jadvallarni nomi bo'yicha qidirish |
| | `notion_read_page` | Sahifa matni, xususiyatlari va To-Do bloklarini o'qish |
| | `notion_read_database` | Jadval ustunlari sxemasi (`schema`) va qatorlarini o'qish |
| | `notion_add_database_row` | Jadval sxemasiga moslab yangi yozuv (qator) qo'shish |
| | `notion_update_database_row` | Mavjud qator qiymatlarini yangilash |
| | `notion_toggle_todo` | Sahifadagi `[ ]` / `[x]` vazifani belgilash |
| | `notion_append_to_page` | Sahifa oxiriga sarlavha, matn yoki To-Do qo'shish |
| | `notion_create_page` | Yangi mustaqil yoki ichki sahifa yaratish |
| | `notion_archive_item` | Sahifa yoki blokni xavfsiz Notion Savatchasiga (`Trash`) olish |
| **Kalendar (4 ta)** | `calendar_list_events` | Sanalar oralig'idagi rejalar va vazifalarni ko'rish |
| | `calendar_add_event` | Toshkent vaqti (`+05:00`) bilan yangi reja/eslatma qo'shish |
| | `calendar_update_event` | Vazifa holati (`Rejada`, `Jarayonda`, `Bajarildi`) yoki vaqtini o'zgartirish |
| | `briefing_configure` | Kunlik ertalabki brifing vaqtini (`07:30`) sozlash yoki yoqish/o'chirish |
| **Web (2 ta)** | `web_search` | DuckDuckGo, Wikipedia (`uz`/`ru`/`en`) va Google News'dan parallel qidirish |
| | `web_read_url` | Havola (`http`/`https`) matnini SSRF himoyasi bilan o'qib chiqish |
| **PC Bridge (10 ta)** | `pc_status` | Kompyuter yoniq/o'chiqligini tekshirish |
| | `pc_list_files` | Ruxsat berilgan papkalardagi fayllar ro'yxatini ko'rish |
| | `pc_search_files` | Fayl nomi hamda `.md`, `.txt`, `.docx`, `.pptx` matni ichidan qidirish |
| | `pc_read_file` | Matnli fayllar hamda `.pptx` va `.docx` hujjatlarini o'qish |
| | `pc_send_file` | Kompyuterdagi faylni (48 MB gacha) Telegram'ga yuborish |
| | `pc_save_note` | Kompyuterda `.md` yoki `.txt` konspekt/qayd yaratish |
| | `pc_save_telegram_file` | Telegram'dan yuborilgan rasm/hujjatni kompyuterga saqlash |
| | `pc_system_info` | CPU, RAM, batareya, disk bo'sh joyi va ochiq dasturlarni ko'rish |
| | `pc_screenshot` | Kompyuter ekranidan skrinshot olib Telegram'ga yuborish |
| | `pc_sleep` | Foydalanuvchi aniq so'raganda kompyuterni `Sleep` rejimiga o'tkazish |

---

## 🔒 Xavfsizlik Yechimlari

- **Yagona ega qulfi (`MY_TELEGRAM_ID`):** Begona Telegram foydalanuvchilariga bot javob qaytarmaydi va AI/API limitini sarflamaydi.
- **Timing-Safe SHA-256 tekshiruv:** Telegram Webhook (`X-Telegram-Bot-Api-Secret-Token`) va PC ko'prigi (`X-PC-Bridge-Secret`) kalitlari `crypto.subtle.timingSafeEqual` orqali tekshiriladi.
- **SSRF himoyasi:** `web_read_url` lokal va ichki tarmoq IP manzillariga (`localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `192.168.0.0/16`, `169.254.0.0/16`) ulanishni va redirectlarni bloklaydi.
- **Qat'iy PC Sandbox (`pc-bridge.ps1`):**
  - Faqat ruxsat berilgan papkalarga kiradi (`..` traversal, boshqa disklar, Symlink va Junction nuqtalari rad etiladi).
  - Botning o'z kod papkasi va `.pc-bridge-secret` fayli AI qurollari uchun 100% yopilgan.
  - Telegram'dan kompyuterga `.exe`, `.bat`, `.ps1`, `.vbs`, `.js`, `.dll`, `.msi` kabi ijro etiluvchi fayllarni saqlash taqiqlangan.

---

## 🚀 O'rnatish va Ishga Tushirish (5 daqiqada)

### 1. Loyihani yuklab olish va KV yaratish

```bash
git clone https://github.com/wheih1/shaxsiy-ai-telegram-bot.git
cd shaxsiy-ai-telegram-bot
npm install

# Cloudflare'ga kirish va KV xotira yaratish
npx wrangler login
npx wrangler kv namespace create BOT_KV
```

Chiqarilgan KV `id` qiymatini `wrangler.jsonc` ichidagi `"YOUR_KV_NAMESPACE_ID"` o'rniga, Notion Kalendar bazangiz ID'sini esa `"YOUR_NOTION_CALENDAR_DATABASE_ID"` o'rniga yozing.

> **Notion Kalendar bazasi ustunlari:** `Vazifa` (`Title`), `Sana` (`Date`), `Holati` (`Status`: `Rejada`, `Jarayonda`, `Bajarildi`), `Izoh` (`Text`), `Eslatma yuborildi` (`Checkbox`).

### 2. Maxfiy kalitlarni kiritish va Deploy qilish

Batafsil namuna `.dev.vars.example` faylida ko'rsatilgan:

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put MY_TELEGRAM_ID
npx wrangler secret put WEBHOOK_SECRET
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put PC_BRIDGE_SECRET
npx wrangler secret put NOTION_API_KEY
# Ixtiyoriy (to'liq OAuth 2.0 uchun):
# npx wrangler secret put NOTION_OAUTH_CLIENT_ID
# npx wrangler secret put NOTION_OAUTH_CLIENT_SECRET

npm run deploy
```

### 3. Telegram Webhook'ni 1 bosishda ulash

Brauzerda Worker manzilingizning `/setup` sahifasini oching:

```text
https://shaxsiy-ai-bot.<SIZNING_SUBDOMAIN>.workers.dev/setup?secret=<SIZNING_WEBHOOK_SECRET>
```

So'ng Telegram botingizga `/start` va `/holat` deb yozib barcha ulanishlarni tekshiring!

### 4. (Ixtiyoriy) Windows Kompyuter Ko'prigini ulash

1. Loyiha papkasida `.pc-bridge-secret` faylini ochib, ichiga `PC_BRIDGE_SECRET` qiymatini yozing.
2. Loyiha papkasida `.pc-bridge-url` faylini ochib, ichiga Worker manzilingizni (`https://shaxsiy-ai-bot.<SIZNING_SUBDOMAIN>.workers.dev`) yozing.
3. Standart ishchi papka `D:\N` va `Desktop\Slaydlar` hisoblanadi (boshqa papka uchun `PC_BRIDGE_ROOT` muhit o'zgaruvchisini belgilashingiz mumkin).
4. Orqa fonda ishga tushirish uchun `pc-bridge-start.bat` ni (Windows yonganda avtomatik ulanishi uchun esa `pc-bridge-autostart-on.bat` ni) ishga tushiring.

---

## 📂 Loyiha Tuzilishi

```text
shaxsiy-ai-telegram-bot/
├── worker.js                    # Cloudflare Worker kirish nuqtasi (fetch + Cron scheduled)
├── wrangler.jsonc               # Worker, KV, Durable Object (PcBridgeDO) va Cron sozlamalari
├── src/
│   ├── config.js                # Modellar zanjiri, yordamchi konfiguratsiya va SHA-256 tekshiruv
│   ├── handler.js               # Telegram xabarlari, ovoz, rasm, hujjat va buyruqlar ishlovchisi
│   ├── gemini.js                # Gemini AI agent sikli, zaxira modellar va 25 ta Function Calling quroli
│   ├── notion.js                # Notion OAuth 2.0, sahifa/jadval parserlari va 9 ta Notion quroli
│   ├── calendar.js              # Kalendar bazasi, 5 daqiqalik eslatmalar va ertalabki brifing
│   ├── pc-bridge.js             # PcBridgeDO (SQLite Durable Object) long-poll navbati va PC qurollari
│   ├── web.js                   # Parallel Web qidiruv (DDG, Wikipedia, Google News) va URL o'quvchi
│   ├── telegram.js              # Telegram Bot API, media yuklash va Webhook ro'yxatdan o'tkazish
│   ├── setup.js                 # /setup va /holat tizim diagnostikasi
│   └── utils.js                 # KV suhbat xotirasi, UTC+5 vaqt va Telegram HTML formatlash
├── pc-bridge.ps1                # Windows PowerShell mahalliy ko'prik agenti (840+ qator)
├── pc-bridge-start.bat          # Ko'prikni orqa fonda yashirin ishga tushirish
├── pc-bridge-stop.bat           # Ko'prikni to'xtatish
├── pc-bridge-autostart-on.bat   # Windows Startup'ga qo'shish
├── pc-bridge-autostart-off.bat  # Windows Startup'dan olib tashlash
├── pc-bridge-hidden.vbs         # Yashirin oyna launcher
├── .dev.vars.example            # Maxfiy kalitlar namunasi
└── LICENSE                      # MIT litsenziyasi
```

---

## 📄 Litsenziya

Ushbu loyiha [MIT License](LICENSE) ostida ochiq manbali (open-source) sifatida taqdim etilgan — bemalol o'rganishingiz, fork qilishingiz va o'z g'oyalaringiz uchun moslashtirishingiz mumkin!
