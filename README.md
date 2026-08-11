# Laporan Pembayaran - WhatsApp Bot

Bot WhatsApp untuk pencatatan pembayaran sekolah dengan ekstraksi data menggunakan AI, integrasi Google Sheets, dan generate nota PDF.

## Fitur

- 📱 **Input via WhatsApp** - Kirim pesan teks atau foto bukti transfer
- 🤖 **Ekstraksi AI** - Otomatis ekstrak nama siswa, kelas, nominal, keterangan
- 📊 **Google Sheets** - Data tersimpan otomatis di Google Sheets
- 📄 **Nota PDF** - Generate nota pembayaran dalam format PDF
- ☁️ **Cloud Storage** - Upload bukti transfer dan nota ke Object Storage (S3-compatible)
- 📋 **Daftar Guru & Siswa** - Validasi otomatis dari database
- ⏱️ **Typing Indicator** - Bot menampilkan status "sedang mengetik"
- ✅ **Konfirmasi Pembayaran** - User konfirmasi sebelum data diproses
- 📊 **Health Check** - Monitoring status semua service
- 📝 **Structured Logging** - Log terstruktur dengan Pino
- 🐳 **Docker Ready** - Support deployment dengan Docker

## Arsitektur

```
WhatsApp → WAHA → Webhook → Express.js → AI Extraction
                                           ↓
                                    Google Sheets (log)
                                           ↓
                                    BullMQ Queue
                                           ↓
                                    Worker Process
                                           ↓
                              ┌────────────┼────────────┐
                              ↓            ↓            ↓
                        Upload Object Storage    Generate PDF   Notifikasi
```

## Prerequisites

- Node.js 18+
- Redis Server
- WAHA instance (WhatsApp HTTP API)
- Google Cloud API (Sheets)
- Object Storage S3-compatible (Oracle Cloud, Cloudflare R2, AWS S3, dll)
- AI API key

## Instalasi

### Manual

```bash
# Clone repository
git clone https://github.com/USERNAME/laporan-pembayaran.git
cd laporan-pembayaran

# Install dependencies
npm install

# Copy dan edit environment file
cp .env.example .env
nano .env

# Build untuk production
npm run build

# Start server
npm run start
```

### Docker

```bash
# Clone dan masuk direktori
git clone https://github.com/USERNAME/laporan-pembayaran.git
cd laporan-pembayaran

# Copy dan edit environment file
cp .env.example .env
nano .env

# Build dan jalankan
docker compose up -d

# Lihat logs
docker compose logs -f app
```

## Environment Variables

| Variable | Required | Deskripsi |
|----------|----------|-----------|
| `AI_API_KEY` | ✅ | API key untuk AI |
| `AI_BASE_URL` | ✅ | URL endpoint AI |
| `AI_MODEL` | ✅ | Model AI yang digunakan |
| `REDIS_URL` | ✅ | URL Redis server |
| `WAHA_API_URL` | ✅ | URL WAHA instance |
| `WA_API_KEY` | ✅ | API key WAHA |
| `ADMIN_PHONE_NUMBER` | ✅ | Nomor admin untuk notifikasi |
| `GOOGLE_APPLICATION_CREDENTIALS_JSON` | ✅ | Path ke file credentials Google |
| `GOOGLE_SHEETS_ID` | ✅ | ID Google Sheets |
| `S3_ENDPOINT` | ✅ | Endpoint Object Storage (S3-compatible) |
| `S3_REGION` | ✅ | Region Object Storage |
| `S3_ACCESS_KEY_ID` | ✅ | Access key Object Storage |
| `S3_SECRET_ACCESS_KEY` | ✅ | Secret key Object Storage |
| `S3_BUCKET_NOTA` | ✅ | Nama bucket nota (receipt PDF) |
| `NOTA_BASE_URL` | ✅ | Base URL nota |
| `S3_BUCKET_BUKTI_TRANSFER` | ✅ | Nama bucket bukti transfer |
| `BUKTI_TRANSFER_BASE_URL` | ✅ | Base URL bukti transfer |
| `TZ` | ❌ | Timezone (default Asia/Jakarta) |
| `RECEIPT_TREASURER_NAME` | ❌ | Nama bendahara di nota |
| `RECEIPT_SIGNATURE_URL` | ❌ | URL tanda tangan/cap nota |
| `LOG_LEVEL` | ❌ | Level logging (default: info) |

## API Endpoints

| Endpoint | Method | Deskripsi |
|----------|--------|-----------|
| `/api/status` | GET | Status sistem |
| `/api/health` | GET | Health check semua service |
| `/api/webhook/waha` | POST | Webhook dari WAHA |
| `/api/refresh/students` | POST | Refresh data siswa |
| `/api/refresh/daftarguru` | POST | Refresh daftar guru |
| `/api/refresh/session` | POST | Hapus semua session |
| `/docs` | GET | Swagger API Documentation |

## WhatsApp Commands

| Command | Deskripsi |
|---------|-----------|
| `/refresh siswa` | Refresh data siswa dari Google Sheets |
| `/refresh daftarguru` | Refresh daftar guru dari Google Sheets |
| `/refresh session` | Hapus semua session |

## Format Input

```
Bayar [Nama Siswa] kelas [Kelas] [Nama Kelas] [Nominal] [Keterangan]
```

**Contoh:**
```
Bayar Ahmad kelas 1 Ruqoyah 500000 SPP Juli
Bayar Budi kelas 2 Halimatus 150000 uang seragam
```

## Struktur Google Sheets

### Sheet: DaftarGuru
| Phone | Nama |
|-------|------|
| 6281234567890 | Ahmad |

### Sheet: Siswa
| Nama Lengkap | Kelas | Nama Kelas |
|--------------|-------|------------|
| Ahmad Fauzi | 1 | Ruqoyah |

### Sheet: DataTransaksi
| Tanggal | Nama Guru | Nama Siswa | Kelas | Nama Kelas | Jumlah | Keterangan | Receipt URL | Bukti Transfer |
|---------|-----------|------------|-------|------------|--------|------------|-------------|----------------|

## Docker Commands

| Command | Deskripsi |
|---------|-----------|
| `docker compose build` | Build image |
| `docker compose up -d` | Start container (background) |
| `docker compose down` | Stop container |
| `docker compose logs -f app` | Lihat logs |
| `docker compose restart app` | Restart app |

## License

MIT
# Placeholder for PR
