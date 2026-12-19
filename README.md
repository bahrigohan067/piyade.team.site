# 🌐 Piyade World | Piyade Dünyası — Oyuncu Topluluğu Web Portalı

Bu proje, **Piyade World (Piyade Dünyası)** Discord sunucusu için geliştirilmiş, iki dilli (**TR / EN**), **Roblox**, **CS2**, **Zula** ve **TLauncher (Minecraft)** oyuncularını bir araya getiren ince ön yüz (**Thin Client**) web sitesidir.

Tüm kalıcı üye verileri, oyun bazlı kayıt başvuruları ve disiplin/uyarı işlemleri doğrudan Discord botunun sunduğu **REST API** servisi üzerinden gerçek zamanlı olarak yönetilir.

---

## 🏗️ Mimari ve Temel Özellikler

- **İnce Ön Yüz (Thin Client):** Web sitesi kendi veritabanını tutmaz; Bot REST API (`services/botApiClient.js`) ile `Authorization: Bearer <API_SECRET>` üzerinden haberleşir.
- **Merkezi Marka ve SEO Yapılandırması (`config/brand.config.js` & `config/site.config.js`):** Marka kimliği (**Piyade World**, **Piyade Dünyası**, **Piyade** ve marka takma adları), Discord davet bağlantısı (`DISCORD_INVITE_URL`), çok dilli `hreflang` / `canonical` bağlantıları, Open Graph / Twitter kartları ve yapılandırılmış JSON-LD (`Organization`, `WebSite`, `WebPage`, `BreadcrumbList`, `FAQPage`) şemaları tek kaynaktan yönetilir.
- **İki Dilli Altyapı (`middlewares/i18n.js` & `locales/`):** `locales/` klasöründeki JSON dosyaları otomatik algılanır (`tr.json`, `en.json`). Dil seçici bu listeden dinamik olarak üretilir. Başvurular yalnızca gönderildiği andaki site diliyle (`lang`) bota iletilir.
- **Oyun Bazlı Kayıt ve Yedek Liste (`config/games.config.js`):** Oyun listesi birincil olarak Bot API `GET /api/games` yanıtından alınıp 5 dakika bellekte önbelleklenir; bot erişilemezse veya yanıt uyumlu değilse 4 oyunlu yedek yapılandırma (`roblox`, `cs2`, `zula`, `minecraft`) devreye girer.
- **Roblox Hesap Doğrulama Proxy'si (`GET /kayit/roblox-kontrol`):** Girişli oturum + CSRF doğrulaması + kullanıcı başına dakikada 10 istek sınırı ile Bot API üzerinden Roblox kullanıcı adı/ID kontrolü yapar; `FOUND`, `NOT_FOUND`, `BANNED`, `TEMPORARY_ERROR` ve `alreadyRegistered` durumlarını kart içinde gösterir.
- **Güvenlik ve Performans:**
  - Discord OAuth2 (`state` doğrulamalı) giriş ve kalıcı dosya tabanlı oturum deposu (`services/sessionStore.js`).
  - Oturum tabanlı CSRF koruması (`middlewares/csrf.js`), tek kullanımlık Idempotency anahtarları (`middlewares/idempotency.js`) ve uç nokta bazlı Rate Limiter (`middlewares/rateLimiter.js`).
  - Çift gönderim engelleme, Post-Redirect-Get (PRG) başarı akışı ve JavaScript kapalı tarayıcılarda da çalışan tek sayfa fallback desteği.
  - Kanıt görsellerinde yalnızca RAM (`multer.memoryStorage`) ve magic-byte (`PNG`, `JPG`, `WEBP`, maks. 5 MB; `SVG` reddedilir) doğrulaması.

---

## 📄 Sayfalar ve Rotalar

| Rota | Erişim Seviyesi | Açıklama |
| :--- | :--- | :--- |
| `GET /` | Herkese Açık | Anasayfa (Piyade World / Piyade Dünyası Hero, oyun evreni kartları, özellikler ve SSS) |
| `GET /kurallar` | Herkese Açık | Genel Kurallar ve Disiplin Yönetmeliği (`M1–M13`, `D1–D3`, `Y1–Y5`) |
| `GET /rehber` & `/rehber/:slug` | Herkese Açık (indekslenebilir) | 6 sade Türkçe topluluk rehberi (`Article`, `BreadcrumbList`, `FAQPage` JSON-LD) |
| `GET /medya-kiti` | Herkese Açık (indekslenebilir) | Kısa/orta/uzun tanıtım metinleri, logo indirme, `theme.css` HEX renkleri ve kullanım kuralları |
| `GET /davet` & `/davet/git` | Herkese Açık (`noindex, follow`) | Çerezsiz Discord davet sayfası ve anonim kaynak bazlı sayaç yönlendirmesi (`?k=`) |
| `GET /llms.txt` | Herkese Açık (`text/plain`) | Yapay zeka sistemleri için düz metin topluluk özeti (sitemap dışında) |
| `GET /yonetim/davet-istatistik` | Yalnızca Developer (taze rol) | Son 7 / 30 / 90 günlük anonim davet görüntüleme/tıklama tablosu (diğerlerine `404`) |
| `GET /etkilesim` | Kaldırıldı (`410 Gone`) | Eski "Atış & Gökyüzü" bölümü kalıcı olarak kaldırıldı (`410 Gone`, `noindex`) |
| `GET /kayit` / `POST /kayit` | Herkese Açık / Girişli | 3 adımlı oyun bazlı kayıt başvurusu (oyunlar, cinsiyet, anket, Orbital Loader & PRG) |
| `GET /kayit/roblox-kontrol` | Girişli (CSRF + 10/dk) | Roblox hesap kontrol proxy uç noktası (JSON) |
| `GET /giris` & `/giris/discord-var-mi` | Herkese Açık (`noindex`) | Giriş merkezi (Discord + Google ile devam et) ve Discord hesap bağlama seçimi |
| `GET /auth/google` & `/callback` | Herkese Açık (`noindex`) | Google OAuth2/OIDC (PKCE S256 + JWKS doğrulama) giriş ve yeniden doğrulama akışı |
| `GET /uye-ol` & `POST /uye-ol` | Geçici Google Oturumu (`noindex`) | 4 adımlı doğrudan site üyesi kayıt sihirbazı (yaş/rızalar, oyunlar, Roblox doğrulama, özet) |
| `GET /profil` | Kayıtlı Discord Üyesi & Google Site Üyesi | Kişisel profil (Discord üyeleri için kayıt + disiplin; Google üyeleri için oyunlar, gizlilik, rızalarım, oturumlarım ve hesabımı sil) |
| `GET /yonetim/uyeler` | Yönetmenlik / Developer | Üye arama, kayıt/oyun bilgisi ve disiplin sicili inceleme |
| `GET /yonetim/uyeler/:id` | Yönetmenlik / Developer | Tekil üye detay, kayıtlı oyunlar ve sicil geçmişi |
| `GET /yonetim/uyari` / `POST /yonetim/uyari` | Yönetmenlik / Developer (taze rol) | Discord üyelerine sözlü/resmi uyarı + alt panelde **Site (Google) Üyelerine Uyarı Ver** ve sicil önizleme/iptal (Orbital Loader) |
| `POST /yonetim/site-uyari` & `/:id/iptal` & `/kanit/:f` | Yönetmenlik / Developer (taze Discord rolü) | Google site üyelerine M/D uyarısı verme, iptal/yeniden hesaplama ve yalnızca yetkililere açık kanıt sunumu (`noindex`) |
| `GET/POST /api/uyari-bildirimleri/*` | Google Site Üyesi (aktif veya askıda) | Kapatılabilir uyarı bildirim kartı ve canlı SSE bildirim akışı (kanıt göstermez) |
| `POST /geri-bildirim` | Sunucudaki Girişli Üyeler | Sağ alt Geri Bildirim hapı (Feedback Pill) |
| `GET /sohbet` | Kayıtlı Üye+ (`CHAT_ENABLED=true`) | Birebir özel sohbet, dosya eki, emoji, 44 profil halkası (`noindex`) |
| `GET /sohbet/gizlilik` | Herkese Açık (`CHAT_ENABLED=true`) | Sohbet gizlilik, 30 günlük saklama ve moderasyon politikası (`noindex`) |
| `GET /sohbet/moderasyon` | Yalnızca Community Official (taze rol) | Rapor / otomatik işaret vakaları, **Site Bildirimleri** sekmesi, yaptırımlar ve denetim kaydı (diğer rollere `404`) |
| `GET /sohbet/moderasyon/denetim` | Community Official / Developer (taze rol) | Salt okunur denetim kaydı (Developer vaka içeriklerine erişemez) |
| `GET /yasal/:slug` | Herkese Açık (indekslenebilir) | 8 yasal belge (`kvkk-aydinlatma`, `acik-riza`, `gizlilik-politikasi`, `cerez-politikasi`, `kvkk-basvuru`, `kunye`, `telif-dmca`, `kotuye-kullanim`) |
| `POST /yasal/kvkk-basvuru` & `/sorgula` | Herkese Açık (3/gün/IP) | KVKK m.11 başvuru formu (`KVKK-YYYY-XXXXX`) ve yalnızca durum gösteren `noindex` sorgulama |
| `GET /bildir` / `POST /bildir` & `/sorgula` | Herkese Açık (5/saat/IP) | 10 kategorili kötüye kullanım / DMCA / KVKK ihlal bildirim tuş takımı (`RPT-YYYY-XXXXX`) |
| `GET /yonetim/kvkk` | Yalnızca Developer (taze rol) | KVKK başvuruları, 30 günlük süre/gecikme takibi ve içeriksiz denetim kaydı (diğerlerine `404`) |
| `GET /yonetim/bildirimler` | Developer & Yönetmenlik (taze rol) | Yasa dışı içerik, Telif/DMCA, KVKK ve genel site bildirimleri ile bulanık kanıt inceleme (diğerlerine `404`) |
| `GET /health` | Sistem | Sunucu, oturum deposu ve Bot API sağlık kontrolü |

---

## 🤖 Bağlı Bot REST API Uç Noktaları

| Bot API Uç Noktası | Kullanım |
| :--- | :--- |
| `GET /api/games` | Desteklenen oyun listesi, etiketler, doğrulama kuralları (5 dk cache + `games.config.js` yedek) |
| `GET /api/roblox/lookup?query=` | Roblox hesap durumu (`FOUND`, `NOT_FOUND`, `BANNED`, `TEMPORARY_ERROR`, `alreadyRegistered`) |
| `GET /api/register/status/:id` | Kullanıcının mevcut kayıt / bekleyen / reddedilen başvuru durumu |
| `POST /api/register` | `{ name, gender, games: [{ id, username }], lang }` başvurusu gönderimi ve hata kodları |
| `GET /api/member/:id/profile` | Profilim sayfası (`displayName`, `registration.games`, disiplin bilgileri) |
| `GET /api/member/:id/activity` | Giriş yapmış üyenin yalnızca kendi aylık etkinlik verisi (bot tarafından gruplanmış) |
| `GET /api/stats/summary` | Anonim `activeThisMonth`, `playingNow`, `uncertainCount`, `computedAt`, `families` (+ eski alanlar) |
| `GET /api/stats/top-games` | Anonim aile bazlı en çok oynanan oyun sıralaması (`group=family`, 60 sn bellek önbellekli) |
| `GET /api/directory` & `POST /api/directory/lookup` | Sohbet üye rehberi ve toplu profil/Roblox avatar çözümleme (60 sn bellek önbellekli) |
| `GET /api/admin/members` & `/:id` | Yönetim üye listesi ve detayında oyun hesapları |

---

## 📊 Canlı İstatistikler, Roblox Gruplama ve Deploy Sırası

### 1. "Bu ay aktif" ve "Şu an oyunda" Gösterimi
- **Hero ve Üst Şerit Tek Kaynak**: Anasayfa Hero alanı ve üst şerit/kenar çubuğu birebir aynı bot yanıtından (`GET /api/stats/summary`) beslenir; site tarafında ayrıca toplama/çarpma yapılmaz.
- **`Bu ay aktif` (`activeThisMonth`)**: Kayıtlı, sunucuda hâlâ bulunan, bot olmayan, takibi açık ve bu ay en az `1 dk` (`MIN_ACTIVE_MINUTES`) süresi olan benzersiz üye sayısı.
- **`Şu an oyunda` (`playingNow`)**: Kayıtlı, takibi açık ve canlı Discord presence ile doğrulanmış aktif oyun oturumu bulunan benzersiz üye sayısı (küçük rozet olarak yanında gösterilir).
- **Son Güncelleme & Çevrimdışı Dayanıklılığı**: Bot yanıtındaki `computedAt` göreli olarak (`"Son güncelleme: ..."`) gösterilir. Site bellek önbelleği **en fazla 60 sn** tutulur. Bot erişilemez veya bozuk yanıt döndürürse site çökmez, bellekteki son iyi veriyi sessiz `"veri güncellenemedi"` ibaresiyle korur.

### 2. Süre Biçimi ve Bot Tarafı Süre Güvenceleri
- Bot tarafında süreler delta esaslı (`lastCheckpointAt`), 120 sn boşluk sınırlı (`MAX_DELTA_SEC`), tek-saat ve ay-sınırı (B3) korumalı hesaplanır; Discord `timestamps.start` ve `STOP_GRACE_SEC` süreye eklenmez.
- Site genelindeki süre biçimleyici (`utils/formatDuration.js`, `public/js/top-games.js`, `public/js/activity-panel.js`) bot ile birebir aynı kuralı uygular (`0 dk`, `1 dk'dan az`, `1 sa`, `1 sa 59 dk`, `41 sa 47 dk`) ve `NaN`/`Infinity`/`undefined` değerlerini asla ekrana basmaz.

### 3. Roblox Aile Gruplama ve `SHOW_FAMILY_BREAKDOWN`
- Site kendi oyun/aile eşleme listesini **tutmaz**; botun `activity.config.js` üzerinden gruplayıp döndürdüğü `families` dizisini doğrudan gösterir.
- Tüm Roblox oyunları tek **`🧱 Roblox`** satırında toplanır (`"Roblox (diğer)"` etiketi artık gösterilmez); Minecraft, CS2 ve Zula ayrı satırlarında kalır.
- Bot tarafında `SHOW_FAMILY_BREAKDOWN: true` açılırsa, site tasarımı bozmadan ilgili satırın altında en çok 5 alt oyun + `+N diğer` kırılım satırını otomatik gösterir (varsayılan kapalıdır).
- Sol menüdeki **"🎮 Etkinliğim"** paneli yalnızca giriş yapmış kayıtlı üyenin kendi oturum kimliğinden (`req.session.user.id`) veri çeker; dışarıdan başka kullanıcı ID'si kabul etmez.

### 4. Bot-Site Sözleşmesi ve Deploy Sırası
- **DEPLOY SIRASI: Önce `tsb.piyade.bot` (Bot), sonra `piyade.team.site` (Site) deploy edilmelidir.**
- Her iki yönde geriye dönük uyumluluk vardır: yeni site eski botla karşılaşırsa (`activeThisMonth`/`families` yoksa) sessizce eski `activeRegisteredCount`/`games` gösterimine düşer; eski site de yeni bottaki korunan eski alanlarla çalışmaya devam eder.
- CSS/JS değişikliklerinde `config/site.config.js` içindeki `ASSET_VERSION` (`2.2.0-<8-hex>`) otomatik yenilenir ve tarayıcı önbelleğini temizler.

### 5. Sorun Giderme (Sayı/Süre Tuhaf Görünüyorsa)
- **Hero/Üst şeritte `"veri güncellenemedi"` veya `👥 —` görüyorsanız**: `/health` ucundan `botApi` durumunu ve `BOT_API_URL` / `API_SECRET` eşleşmesini kontrol edin.
- **Sayı beklediğinizden farklıysa**: Discord'da Developer olarak `/aktivitem` -> `🛠️ Sistem Durumu` panelinden `activeThisMonth`, `playingNow`, `belirsiz` ve `Süre Sağlığı` satırlarına bakın.
- **Sıralama saatleri yüksek görünüyorsa**: Gösterilen değer kişi başı ortalama değil, **tüm aktif oyuncuların bu ayki toplam süresidir** (AFK açık kalan oyunlar dahil).
- **Değişiklikler tarayıcıda görünmüyorsa**: Sayfa kaynağında `/css/style.css?v=2.2.0-...` sürüm kodunun yenilendiğini doğrulayın (`npm test` ve `npm run verify:clean`).

---

## ⚙️ Çevre Değişkenleri (`.env`)

```env
PORT=3001
NODE_ENV=development
BASE_URL=http://localhost:3001
SITE_NAME=Piyade World

BOT_API_URL=http://localhost:3000
API_SECRET=super_secret_piyade_bot_api_key_2026

DISCORD_CLIENT_ID=123456789012345678
DISCORD_CLIENT_SECRET=your_discord_client_secret_here
SESSION_SECRET=piyade_session_secret_change_me_in_production_key_123456

# Opsiyonel
RAILWAY_VOLUME_MOUNT_PATH=/data
DISCORD_INVITE_URL=https://discord.gg/davet_kodunuz
GOOGLE_SITE_VERIFICATION=

# Google ile Devam Et (Opsiyonel — boşsa Google düğmesi gizlenir ve açılışta tek satır uyarı verilir)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
NEW_MEMBER_RESTRICTION_HOURS=24

# Sohbet Sistemi Özellik Bayrakları (Varsayılan KAPALI)
CHAT_ENABLED=false
CHAT_GOOGLE_MEMBERS_ENABLED=true
# Genel Sohbet grubu yöneticilerinin virgülle ayrılmış Discord ID listesi (koda sabit yazılmaz)
CHAT_GROUP_ADMIN_DISCORD_IDS=
MOD_PANEL_ALSO_DEVELOPER=false

# Oyun Bazlı Discord Rol ID'leri (config/games.config.js)
GAME_ROLE_ROBLOX=
GAME_ROLE_CS2=
GAME_ROLE_ZULA=
GAME_ROLE_MINECRAFT=

# Yasal Sayfalar, KVKK & Künye (Boş bırakılan alanlar "[Doldurulacak: ...]" görünür)
LEGAL_CONTROLLER_NAME=
LEGAL_ADDRESS=
LEGAL_EMAIL=
LEGAL_PHONE=
LEGAL_KEP=
LEGAL_REGISTRY_NO=
LEGAL_TAX_NO=
LEGAL_VERBIS_STATUS=
LEGAL_REVIEWED=false
LEGAL_KVKK_RETENTION_DAYS=1095
LEGAL_REPORT_RETENTION_DAYS=365
```

---

## 🚀 Kurulum ve Doğrulama

```bash
# Bağımlılıkları yükle
npm install

# Geliştirme modunda başlat
npm run dev

# Üretim modunda başlat
npm start

# Birim ve sözleşme testlerini çalıştır (Node yerleşik node:test)
npm test

# Railway temiz kurulum ve açılış doğrulama testini çalıştır
npm run verify:clean
```

---

## 💬 Sohbet Sistemi: Genel Sohbet Grubu, Birebir Sohbet, Dosya Gönderme, Profil Kartı ve Moderasyon

- **Özellik Bayrağı (`CHAT_ENABLED` & `CHAT_GOOGLE_MEMBERS_ENABLED`):** `CHAT_ENABLED` varsayılan olarak **KAPALI (`false`)** durumdadır. Kapalıyken tüm `/sohbet*` ve `/sohbet/moderasyon*` adresleri `404` döner ve menüde sohbet/moderasyon öğeleri görünmez. `CHAT_GOOGLE_MEMBERS_ENABLED` varsayılan olarak `true`'dur; `false` yapıldığında Google site üyelerinin sohbete erişimi kapatılır.
- **Zorunlu "Genel Sohbet" Grubu (`group:genel`) ve Grup Yöneticisi (`CHAT_GROUP_ADMIN_DISCORD_IDS`):**
  - Sohbete erişimi olan tüm Discord ve site üyeleri otomatik olarak **🌐 Genel Sohbet** grubunun üyesidir; liste başında sabit durur, ayrılınamaz (yalnızca kullanıcı bazlı "Bildirimleri sessize al" ayarı vardır) ve ilk girişte açık gelir.
  - Grupta "Görüldü" bilgisi yoktur; okunmamış sayacı, "Yeni mesajlar" ayırıcısı, ek dosyalar, raporlama ve moderasyon aynen çalışır. Aşırı yük koruması olarak kullanıcı başına dakikada en çok **12** grup mesajı ve kısa sürede aynı mesajın tekrarı engellenir.
  - Grup yöneticileri yalnızca `CHAT_GROUP_ADMIN_DISCORD_IDS` (virgülle ayrılmış Discord ID listesi) ortam değişkeninden okunur (kodda sabit ID yoktur) ve **yalnızca Discord oturumu** ile doğrulanır. Grup yöneticisi gruptaki kurallara aykırı mesajları silebilir (yerinde *"Bu mesaj yönetici tarafından kaldırıldı"* izi kalır, ekler silinir ve içeriksiz denetim kaydı yazılır); DM'lere özel erişim **kazanmaz**.
- **Profil Bilgi Kartı (Nebula Glass Card) ve Oyun Gizliliği:**
  - Sohbetteki herhangi bir avatara veya isme tıklandığında tıklanan avatardan yaylanarak (`NexusSpring`) açılan **Nebula Glass Card** bilgi kartı (mobilde alttan açılan sayfa) gösterilir; kartın 3 bulutsu rengi üyenin kendi profil halkasındaki ilk 3 renkten türetilir.
  - Kartta üyenin oyun kullanıcı adları, kopyalama düğmesi, Roblox profil bağlantısı ve `Mesaj Yaz` / `Engelle` / `Raporla` (kendi kartında `Profilimi düzenle`) bulunur. Üyenin **"Oyun kullanıcı adlarımı profilimde göster"** ayarı kapalıysa veriler sunucudan hiç gönderilmez.
- **Kayıpsız `convId` Geçişi (`_` -> `~`) ve Mesaj İsteğinin Kaldırılması:**
  - Discord (`\d+`) ve Google (`g_m_...`) kimliklerinin çakışmaması için birebir sohbet ayracı `~` olarak güncellenmiştir. Açılışta eski `_` ayraçlı dosyalar varsa `backups/` altına yedek alınarak tek seferlik, kayıpsız ve geri alınabilir (`rollbackLegacyConvIdMigration`) biçimde taşınır.
  - Eski "mesaj isteği" özelliği ve `CHAT_FIRST_CONTACT_REQUEST` değişkeni tamamen kaldırılmıştır; engelleme ve *"bana kim yazabilir"* ayarları aynen korunur.
- **Kalıcı Depolama (Railway Volume):** Sohbet verileri `${RAILWAY_VOLUME_MOUNT_PATH}/chat/` altında saklanır (`conversations/*.jsonl`, `conversations/*.state.json`, `users.json`, `files/`, `tmp/`, `moderation/`, `modlog.jsonl`). Volume tanımlı değilse yerel `.chat-data/` klasörü kullanılır ve tek satırlık uyarı verilir. Depolama katmanı (`services/chatStore.js`) değiştirilebilir arayüzle yazılmıştır; ileride SQLite/PostgreSQL'e geçilebilir.
- **Gerçek Zamanlı Akış (SSE) ve Tek Kopya Notu:** `/sohbet/akis` uç noktası harici WebSocket paketi olmadan yerleşik SSE (25 sn heartbeat, `X-Accel-Buffering: no`, `Last-Event-ID`, kullanıcı başına maks. 5 bağlantı) kullanır. Abone listesi süreç içi bellekte tutulur; ileride birden fazla sunucu kopyası (multi-instance / yatay ölçekleme) çalıştırılırsa ortak bir Pub/Sub kanalı (örn. Redis Pub/Sub) eklenmelidir.
- **Tarayıcı Bildirimleri & Gelecek Web Push Notu:** Sekme açıkken/arka plandayken isteğe bağlı `Notification` API bildirimi (önizleme varsayılan kapalı) ve Web Audio sesi desteklenir. Sekme tamamen kapalıyken anlık itme bildirimi (Web Push) bu sürümde yoktur; ileride Service Worker ve VAPID anahtarlarıyla eklenebilir.
- **30 Günlük Otomatik Saklama ve Dosya Güvenliği:**
  - Tüm mesajlar ve ek dosyalar **30 gün** sonra günlük otomatik temizlik göreviyle (TSİ 03:00 + açılış telafisi) kalıcı olarak silinir; sahipsiz disk dosyaları ve 1 saati geçen yarım `tmp/` dosyaları da temizlenir.
  - Yalnızca magic-byte doğrulamasından geçen `PNG, JPG/JPEG, GIF, WEBP` (8 MB), `PDF` (10 MB; `/JavaScript` ve `/Launch` reddedilir), `TXT` (1 MB; geçerli UTF-8, NUL yok) ve `MP4/WEBM` (50 MB; HTTP `Range` destekli) kabul edilir. Bir mesaja en çok 5 dosya, kullanıcı başına dakikada 10 yükleme ve günde 200 MB kota uygulanır; disk doluluğu `%90` eşiğini aşarsa yeni yüklemeler reddedilir.
  - Yüklenen JPEG fotoğraflardaki konum/kamera verileri (EXIF/APP1 ve APP13) sunucuya kaydedilmeden önce bağımlılıksız bayt ayrıştırıcısıyla otomatik silinir.
- **Moderasyon ve Gizlilik İlkesi:**
  - **Sohbetler rutin olarak izlenmez.** Moderatör panelinde sohbet listesi gezme veya kullanıcı adıyla sohbet arama uç noktası kesinlikle yoktur.
  - `Community Official` (`1570767625188016259`) rolü her istekte Bot API'den **taze** doğrulanır; rolü olmayan herkese (Developer dahil, `MOD_PANEL_ALSO_DEVELOPER=true` olmadıkça) `404` döner. Developer yalnızca salt okunur `/sohbet/moderasyon/denetim` kaydını görebilir.
  - Yerel otomatik filtre yalnızca metinleri tarar ve **mesajları asla engellemez**; görsel ve videolar otomatik taranmaz (uygunsuz medya için kullanıcı rapor yolu kullanılır).
  - Raporlanan/işaretlenen vakaların kopyalanmış anlık görüntüleri ve korunan ekleri vaka kapandıktan sonra en geç **7 gün** içinde (açık vakalar en çok **90 gün** sonunda otomatik kapatılarak) silinir. İçeriksiz yaptırım ve denetim kayıtları (`modlog.jsonl`) **1 yıl** saklanır.

---

## ⚖️ Yayınlamadan Önce Doldurulacaklar (Yasal & KVKK Kontrol Listesi)

Yasal sayfalar (`content/legal/tr/` ve `content/legal/en/`) gerçek sistem veri akışına göre hazırlanmıştır ve hiçbir yasal bilgi kodda uydurulmamıştır. Yayına almadan önce şu adımları tamamlayın:

- [ ] **Veri Sorumlusu ve Künye Bilgilerini Railway Variables’a Girin:**
  - `LEGAL_CONTROLLER_NAME` *(Zorunlu)* — Veri sorumlusu / site işletmecisi adı veya unvanı
  - `LEGAL_ADDRESS` *(Zorunlu)* — Açık tebligat / iletişim adresi
  - `LEGAL_EMAIL` *(Zorunlu)* — Resmi KVKK / DMCA / hukuki iletişim e-postası
  - `LEGAL_VERBIS_STATUS` *(Zorunlu)* — VERBİS kayıt durumu veya muafiyet beyanı
  - `LEGAL_PHONE`, `LEGAL_KEP`, `LEGAL_REGISTRY_NO`, `LEGAL_TAX_NO` *(Varsa isteğe bağlı)*
- [ ] **Hazırlık Kontrol Betiğini Çalıştırın:** `node scripts/legal-check.js` (eksik alanları, `LEGAL_REVIEWED` durumunu ve tüm metin sürümlerini listeler; üretim öncesi `node scripts/legal-check.js --strict` ile doğrulayın).
- [ ] **Hukuki İnceleme Yaptırın:** `kvkk-aydinlatma.md` içindeki KVKK m.5 hukuki sebep eşleştirmelerini (*"hukuki doğrulama gerekli"* notlu alanlar), KVKK m.9 yurt dışı aktarım dayanağını ve `acik-riza.md` maddelerini bir hukukçuya inceletin.
- [ ] **Taslak Uyarısını Kaldırın:** Hukuki inceleme tamamlandığında Railway Variables üzerinden `LEGAL_REVIEWED=true` yapın (`false` iken her yasal sayfanın en üstünde taslak uyarısı gösterilir).
- [ ] **Saklama Sürelerini Gözden Geçirin:** `LEGAL_KVKK_RETENTION_DAYS` (varsayılan `1095` gün) ve `LEGAL_REPORT_RETENTION_DAYS` (varsayılan `365` gün) değerlerinin politikanızla uyumlu olduğundan emin olun.
- [ ] **Gelecek Özellikler Notu:** Google ile giriş, `pw_remember` hatırlama çerezi, doğrudan site üyeliği, sohbet profilinde oyun kullanıcı adlarının gösterilmesi ve **Google site üyesi uyarı/yaptırım sistemi** yayına alınmış; `kvkk-aydinlatma.md` (`v1.2`), `gizlilik-politikasi.md` (`v1.1`), `cerez-politikasi.md` (`v1.1`) ve `consents.config.js` buna göre güncellenmiştir.

---

## ⚖️ Site (Google) Üyeleri Uyarı & Yaptırım Sistemi (Discord → Site Eşleştirmesi)

`/yonetim/uyari` sayfasında mevcut Discord uyarı panelinin altında ikinci bir panel (**🌐 Site (Google) Üyelerine Uyarı Ver**) yer alır. Tüm kural maddeleri tek kaynak olan [`config/rules.config.js`](config/rules.config.js) dosyasından okunur; site karşılıkları, eşikler ve saklama süreleri [`config/warnings.config.js`](config/warnings.config.js) üzerinden yönetilir. Google site üyeleri asla yetkili olamayacağı için **`Y1–Y5` yetkili kuralları bu panelde bulunmaz**.

### 1. Puan Kademeleri ve Eşik Eşleştirme Tablosu

| Toplam Puan / Eşik | Discord Karşılığı (`warningManager.js`) | Site (Google Üyesi) Karşılığı (`warnings.config.js`) |
| :--- | :--- | :--- |
| **0–2 Puan** | Kademe 0 (Uyarı rolü yok) | Temiz / Kademe 0 |
| **3–5 Puan** | `Uyarı 1` rolü | `Uyarı 1` kademe etiketi |
| **6–8 Puan** | `Uyarı 2` rolü | `Uyarı 2` kademe etiketi |
| **9–11 Puan** | `Uyarı 3` rolü | `Uyarı 3` kademe etiketi |
| **12–14 Puan** | `Uyarı 4` rolü | `Uyarı 4` kademe etiketi |
| **10 Puan Eşiği (İLK geçiş — idempotent)** | Otomatik **+3 Gün Timeout** | **3 Gün Sohbet Susturma** (DM & Genel Sohbet yazma kapalı, okuma açık; tek `sanctions.json` kaydı) |
| **15+ Puan Eşiği (İLK geçiş — idempotent)** | `Uyarı 5` + **1 Hafta `@Askıda`** | `Uyarı 5` + **7 Gün Hesap Askıya Alma** (yalnızca Askı Ekranı, kendi bildirimleri ve `/kurallar` açık; sohbet ve diğer paneller kapalı) |

### 2. Kural Maddeleri Eşleştirme Tablosu (`M1–M13`, `D1–D3`)

| Madde | Kural Başlığı | Discord Karşılığı | Site (Google Üyesi) Karşılığı |
| :--- | :--- | :--- | :--- |
| **M1** | Küfür / Hakaret | `+2 Ceza Puanı` | `+2 Ceza Puanı` |
| **M2** | Reklam & Ticari Faaliyet | `Kalıcı Yasak (Permanent Ban)` | **Kalıcı Hesap Yasağı** (`status: banned`, `googleSub` özet listesi, yeniden üyelik engelli) |
| **M3** | Aşırı Övünme / Rahatsız Etme | `+1 Ceza Puanı` | `+1 Ceza Puanı` |
| **M4** | Taciz | `2 Gün Timeout` | **2 Gün Sohbet Susturma** |
| **M5** | Kanal Amacı Dışında Kullanım | `+3 Ceza Puanı` | `+3 Ceza Puanı` |
| **M6** | Cinsel İçerik | `+8 Ceza Puanı` | `+8 Ceza Puanı` |
| **M7** | Kavga Ortamı Yaratma | `+4 Ceza Puanı` | `+4 Ceza Puanı` |
| **M8** | Zorbalık & Soğutma | `+5 Ceza Puanı` | `+5 Ceza Puanı` |
| **M9** | Başka Sunucuya Davet | `Doğrudan @Yasaklı Rolü` | **Kalıcı Hesap Yasağı** (`status: banned`, `googleSub` özet listesi, yeniden üyelik engelli) |
| **M10** | +18 & Ayrımcılık Paylaşımı | `1 Gün Timeout` | **1 Gün Sohbet Susturma** |
| **M11** | Irkçılık & Ayrımcılık | `1 Gün Timeout` | **1 Gün Sohbet Susturma** |
| **M12** | Küçümseme & Dalga Geçme | `+2 Ceza Puanı` | `+2 Ceza Puanı` |
| **M13** | 3. Taraf Yazılım / Hile | `1 Gün Timeout` | **1 Gün Sohbet Susturma** |
| **D1** | Önemli Kanallara Boş Mesaj | `+3 Ceza Puanı` | `+3 Ceza Puanı` |
| **D2** | Sohbet & Ses Paneli Spamı | `+3 Ceza Puanı` | `+3 Ceza Puanı` |
| **D3** | Ses Kanalında Bildirim Yağmuru | `+3 Ceza Puanı` | `+3 Ceza Puanı` |
| **Y1–Y5** | Yetkili Disiplin Kuralları | Yetkili uyarısı / yetki alma | **Uygulanmaz** (Google üyeler yetkili olamaz) |

### 3. Otomatik Af, İptal, Saklama Süreleri ve Denetim
- **30 Günlük Otomatik Af (`WARNING_AMNESTY_DAYS=30`):** Son puanlı uyarısından itibaren 30 gün boyunca yeni ceza puanı almayan üyenin puanı ve kademesi günlük bakım işiyle (ve açılış telafisiyle) otomatik sıfırlanır. Süresi dolan 7 günlük hesap askısı ve sohbet susturmaları otomatik kalkar; kalıcı yasak yalnızca yetkili iptaliyle kalkar.
- **İptal ve Yeniden Hesaplama:** Yetkili, seçili üyenin sicil önizlemesinden herhangi bir kaydı zorunlu gerekçe yazarak iptal ettiğinde puanlar yeniden hesaplanır; o kayıttan doğan susturma, askı veya kalıcı yasak başka bir aktif kayıtla desteklenmiyorsa otomatik kaldırılır.
- **Saklama Süreleri ve Hesap Silme:** Uyarı kayıtları ve içeriksiz denetim kaydı (`${VOLUME}/warnings/audit.jsonl`) kayıt süresi dolduktan/af/iptal sonrası **12 ay** (`WARNING_RECORD_RETENTION_DAYS=365`, `WARNING_AUDIT_RETENTION_DAYS=365`), yalnızca yetkililere açık kanıt görselleri (`${VOLUME}/warnings/evidence/`) en fazla **6 ay** (`WARNING_EVIDENCE_RETENTION_DAYS=180`) saklanır ve günlük bakım işiyle silinir. Hesap silindiğinde kişisel bağlantılar ve kanıt dosyaları derhal kaldırılır, geriye yalnızca kimliksiz denetim satırı kalır.
- **Bildirim ve Gizlilik:** Uyarı/yaptırım alan Google üyesi bir sonraki girişinde ve çevrimiçiyken canlı SSE ile kapatılabilir bir bildirim kartı görür (kural kodu/adı, gerekçe, puan, yaptırım ve bitişi); **kanıt dosyası/bağlantısı üyeye asla gösterilmez**. Denetim kaydı gerekçe ve kanıt içeriği tutmaz.

---

## 🔑 Google ile Devam Et — Google Cloud Console Kurulum Adımları

`GOOGLE_CLIENT_ID` veya `GOOGLE_CLIENT_SECRET` boş bırakılırsa sitedeki **"Google ile devam et"** düğmesi otomatik olarak gizlenir ve sunucu açılışında tek satırlık uyarı yazar; mevcut Discord girişi kesintisiz çalışmaya devam eder. Google ile girişi etkinleştirmek için şu adımları izleyin:

1. **Google Cloud Console'a Giriş Yapın:** [https://console.cloud.google.com/](https://console.cloud.google.com/) adresine gidin ve yeni bir proje oluşturun (örn. `Piyade World`).
2. **OAuth Onay Ekranını (OAuth Consent Screen / Branding) Ayarlayın:**
   - Sol menüden **APIs & Services → OAuth consent screen** (veya **Google Auth Platform → Branding / Audience**) bölümüne girin.
   - Kullanıcı türünü **External** seçin.
   - Uygulama adı: `Piyade World`, kullanıcı destek e-postası ve geliştirici iletişim e-postası alanlarını doldurun.
   - Uygulama ana sayfası: `https://<sitenizin-adresi>`, Gizlilik Politikası: `https://<sitenizin-adresi>/yasal/gizlilik-politikasi`, Kullanım/Kurallar: `https://<sitenizin-adresi>/kurallar`.
   - Kapsamlar (Scopes): yalnızca `openid`, `email`, `profile` yeterlidir (ek hassas kapsam gerekmez).
   - Test kullanıcılarıyla doğruladıktan sonra uygulamayı **In production (Publish App)** durumuna alın.
3. **OAuth 2.0 İstemci Kimliği (Client ID) Oluşturun:**
   - **APIs & Services → Credentials → + Create Credentials → OAuth client ID** yolunu izleyin.
   - Uygulama türü olarak **Web application** seçin.
   - **Authorized JavaScript origins** bölümüne sitenizin kök adresini ekleyin:
     - Canlı (Railway): `https://piyade-team-tsb.up.railway.app` (veya `BASE_URL` değeriniz)
     - Yerel test için (isteğe bağlı): `http://localhost:3001`
   - **Authorized redirect URIs** bölümüne tam geri dönüş adresini ekleyin:
     - Canlı: `${BASE_URL}/auth/google/callback` (örn. `https://piyade-team-tsb.up.railway.app/auth/google/callback`)
     - Yerel test için (isteğe bağlı): `http://localhost:3001/auth/google/callback`
4. **Railway Variables'a Ekleyin:**
   - Oluşturulan **Client ID** değerini Railway'de `GOOGLE_CLIENT_ID` olarak ekleyin.
   - Oluşturulan **Client Secret** değerini Railway'de `GOOGLE_CLIENT_SECRET` olarak ekleyin.
   - `BASE_URL` değişkeninin sondaki `/` olmadan canlı adresinizle birebir aynı olduğundan emin olun (`https://piyade-team-tsb.up.railway.app`).
   - İsteğe bağlı olarak yeni Google üyelerinin sohbette dosya/bağlantı bekleme süresini `NEW_MEMBER_RESTRICTION_HOURS=24` ile ayarlayabilirsiniz.
5. **Önemli Deploy Sırası:** Google site üyeliği bot API'sindeki `site-guest`, `site-service` ve `/api/roblox/site-claims` uçlarını kullanır. **Önce `tsb.piyade.bot` (Bot), ardından `piyade.team.site` (Site) deploy edilmelidir.**

---

## 💬 Sohbet İyileştirmeleri: Grup Yöneticisi Kurulumu, Tam Ekran ve Sessiz Yeniden Bağlanma

### 1. Railway'de `CHAT_GROUP_ADMIN_DISCORD_IDS` Ayarlama Adımları
1. Railway projenizde **site servisini** (`piyade.team.site`) açın ve **Variables** sekmesine gidin.
2. **New Variable** deyip değişken adını **büyük-küçük harf birebir aynı** yazın: `CHAT_GROUP_ADMIN_DISCORD_IDS`
3. Değer olarak Discord kullanıcı ID'nizi yazın (birden fazla kişi için virgül, noktalı virgül, boşluk veya yeni satırla ayırabilirsiniz; yanlışlıkla kopyalanan tırnak, BOM veya görünmez boşluklar sunucuda otomatik temizlenir).
   - Örnek: `1133815339898122999, 224466880011223344`
   - Not: Yalnızca Discord oturumlu üyeler grup yöneticisi olabilir; Google site üyeleri asla yönetici sayılmaz.
4. Değişikliği kaydettikten sonra servisin **redeploy** olmasını bekleyin.
5. Deploy tamamlandığında siteden **çıkış yapıp tekrar Discord ile giriş yapın** (mevcut oturumun tazelenmesi için).
6. **Developer Teşhis Kutusu:** Bot API'den taze doğrulanmış Discord **Developer** rolündeyseniz, `/sohbet` sayfasında **⚙️ Sohbet Ayarları** penceresinin en altında **🛠️ Grup yöneticisi durumu** kutusunu görebilirsiniz. Bu kutu tanımlı yönetici sayısını, oturum ID'nizin son 4 hanesini, listedeki ID'lerin son 4 hanesini ve eşleşme durumunu (`MATCH`, `ENV_EMPTY`, `ENV_PARSE_EMPTY`, `NOT_IN_LIST`, `NOT_DISCORD_SESSION`) ile anonim bağlantı istatistiklerini gösterir (tam Discord ID'leri asla gösterilmez ve loglanmaz).

### 2. Gerçek Zamanlı Bağlantı (SSE) ve Çevrimdışı Dayanıklılık Mimarisi
- **Sıkıştırma Dışlama ve 15 sn Heartbeat:** `middlewares/compression.js`, `text/event-stream` ve `/akis` isteklerini tamponlamadan/sıkıştırmadan doğrudan geçirir. `services/chatSseHub.js` her `15` saniyede bir hem `: ping` yorum satırı hem de `event: ping` gönderir; kullanıcı başına en fazla `8` eşzamanlı bağlantıya izin verir ve aşılırsa en eski bağlantıyı nazikçe kapatır.
- **Sekmeler Arası Tek Bağlantı (`public/js/realtime.js`):** `navigator.locks` ile tek lider sekme seçilir, SSE olayları `BroadcastChannel` üzerinden diğer sekmelere aktarılır (desteklemeyen tarayıcılarda her sekme doğrudan bağlanır).
- **Sessiz Yeniden Bağlanma & Kuyruk:** Kısa kopuşlarda (`< 3 sn`) kullanıcı hiçbir uyarı görmez; `3 sn`'den uzun kopuşlarda veya tarayıcı çevrimdışıyken üstte cam hap (`20px` Orbital Loader), `12 sn`'den uzun kopuşlarda konuşma üzerinde tıklamaları engellemeyen bulanık yükleme katmanı (`48px` Orbital Loader) görünür. Çevrimdışı yazılan metin mesajları `sessionStorage` kuyruğunda (`clientId` ile) saklanır ve bağlantı gelince sırayla, tekilleştirilerek gönderilir. Yalnızca HTTP `401` oturum bitişinde giriş ekranına yönlendirir; ağ hataları veya `5xx` yanıtları kullanıcıyı asla siteden atmaz.

---

## 🌐 Sunucularımız (`/sunucular`) ve Developer Yönetim Paneli (`/yonetim/sunucular`)

Giriş yapmış tüm üyeler (kayıtlı Discord üyeleri ve aktif Google/Site üyeleri) sol menüdeki **🌐 Sunucularımız** bölümünden Piyade adıyla bağlantılı Discord sunucularını Discord davet önizleme kartları ve Nexus UI **3D Card Carousel** vitriniyle görebilir.

### 1. Yeni Sunucu Ekleme ve Yönetme (`/yonetim/sunucular`)
- Yalnızca Bot API'den taze doğrulanan **Discord Developer** rolüne açıktır (diğer tüm roller ve Google üyeleri için `404` döner).
- Davet giriş kutusu şu biçimleri kabul eder: `KOD`, `discord.gg/KOD`, `discord.com/invite/KOD`, `discordapp.com/invite/KOD` (`https://` öneki olabilir). Başka alan adları SSRF koruması gereği reddedilir.
- **Doğrula** düğmesi Discord'dan canlı bilgi çeker ve üyelerin göreceği kartın birebir aynısını önizleme olarak gösterir; en fazla **24** sunucu eklenebilir ve aynı davet kodu veya aynı `guildId` mükerrer eklenemez.
- **Kalıcı Davet Önerisi:** Süresi dolacak davetler (`expires_at`) eklendiğinde veya listede yer aldığında yönetim paneli sarı uyarı gösterir. Sunucuların bağlantısının bozulmaması için Discord'da **"Asla sona ermez / Sınırsız kullanım" (Never expire)** kalıcı davet bağlantısı oluşturmanız önerilir.
- Tüm ekleme, düzenleme, silme, sıralama, gizleme, öne çıkarma ve yenileme işlemleri içeriksiz olarak `${RAILWAY_VOLUME_MOUNT_PATH}/servers/audit.jsonl` dosyasına kaydedilir ve **1 yıl** saklanır.

### 2. Tazeleme Aralığı (`SERVERS_REFRESH_MIN`) ve Discord API Nezaket Notu
- `SERVERS_REFRESH_MIN` ortam değişkeniyle arka plan tazeleme aralığını dakika cinsinden ayarlayabilirsiniz (varsayılan: `10`, geçerli aralık: `1–1440`).
- Sunucu açılışından **20 saniye** sonra ilk tazeleme yapılır; kayıtlar **sırayla** ve aralarında **1,5 saniye** bekleyerek tazelenir, `429 Retry-After` yanıtlarına uyulur.
- **Discord API Nezaket Notu:** Karttaki oyun simgeleri (`/api/v10/applications/public`) ve sunucu etiket/profil alanları (`profile.traits`, `brand_color_primary`, `game_application_ids`) Discord'un belgelenmemiş (undocumented) alanlarıdır; Discord bunları ileride değiştirebilir veya kapatabilir. Panel savunmacı olarak yazılmıştır — bu alanlar gelmese veya hata verse bile ilgili satırlar sessizce gizlenir, kartlar ve davet düğmeleri kesintisiz çalışmaya devam eder.

---

## 🎨 Arayüz Düzeni, Sosyal Bağlantılar, Form Kontrolleri ve Onay Efekti

### 1. Alt Bilgi Sosyal Şeridi (`config/social.config.js`)
- Instagram (`https://www.instagram.com/piyadeworld/`), YouTube (`https://www.youtube.com/channel/UC-EPl_1ZtyhpGoseS404sPw`) ve Mağaza (`https://www.shopier.com/piyade_world`) bağlantıları `config/social.config.js` dosyasından tek kaynak olarak okunur.
- Görünür etiketler ve erişilebilirlik metinleri `locales/tr.json` ve `locales/en.json` içindedir; alt bilginin yasal satırının üstünde cam şerit halinde satır içi çizgi SVG simgelerle gösterilir.
- SEO JSON-LD `Organization.sameAs` listesine yalnızca sosyal medya profilleri (Instagram ve YouTube) eklenir; mağaza adresi `sameAs` listesine dahil edilmez.

### 2. Sohbet Tipografisi ve "Görünüm" Sekmesi
- Tüm sohbet balon tipografisi (mesaj metni, gönderen adı, saat, görüldü, gün ayırıcı ve sadece-emoji jumbo mesajlar) tek bir `--chat-msg-size` CSS değişkeninden (varsayılan `13.5px`, oranlar sabit) türer; dokunmatik/mobil cihazlarda iOS yakınlaştırmasını önlemek için yeni mesaj kutusu (`composer`) `16px` kalır.
- Sol sohbet listesi genişliği korunurken (`340px` / geniş ekranda `380px`) avatarlar `42px` ve satır boşlukları daha kompakt hale getirilmiştir.
- Sohbet ayarlarındaki **Görünüm** sekmesi `12–20px` arası canlı önizlemeli boyut çubuğu ve **Varsayılana dön (13.5)** düğmesi sunar. Tercih hem sunucudaki sohbet profilinde (`ui.msgSize`, Discord ve Google üyeleri) hem de `localStorage["piyade_chat_msg_size"]` anahtarında saklanır ve `<head>` içindeki küçük satır içi betikle ilk boyamadan önce uygulanır.

### 3. Kutusuz Dosya Seçimi (`public/js/ui-file.js`), Özel Diyaloglar (`public/js/ui-dialog.js`) ve Kontrol Denetimi
- Tüm tarayıcı varsayılanı form kontrolleri (`checkbox`, `radio`, `select`, `range`, `color`, `date`, `time`, `number`, `progress`, `meter`, `textarea`, `autofill`) saf CSS ve `theme.css` değişkenleriyle temaya uyumlu hale getirilmiştir.
- `public/js/ui-file.js` sayfadaki ve `MutationObserver` ile sonradan eklenen tüm `<input type="file">` öğelerini kutusuz, çerçevesiz, tema uyumlu yazı (`📎 Dosya seç` / `Dosya seçilmedi` / `✕ Kaldır`) görünümüne çevirir.
- Özel dosya seçici arayüzü bulunan alanlarda (ör. sohbetin 📎 ek düğmesi `#chatFileInput` veya ileride eklenecek sürükle-bırak galeri alanı) `<input type="file" data-ui-file="off">` özniteliği ile otomatik dönüşüm devre dışı bırakılabilir. İsteğe bağlı `data-ui-file-max-mb="5"` veya `data-ui-file-hint="..."` ile aynı satırda soluk ipucu gösterilebilir.
- Tarayıcı varsayılanı `alert/confirm/prompt` çağrıları tamamen kaldırılmış; yerine odak tuzağına sahip, Promise döndüren `window.confirmDialog()` / `window.alertDialog()` (`public/js/ui-dialog.js`) getirilmiştir.
- `node scripts/check-native-controls.js` (ayrıca `npm run verify:clean` içine dahildir) stilsiz form kontrolü veya `alert/confirm/prompt` çağrısı kalmadığını otomatik doğrular.

### 4. Onay Butonları Parlama & Cam Kırığı Efekti (`public/js/ui-fx.js` & `config/ui-fx.config.js`)
- Birincil onay/kaydet/gönder (`button.btn-primary`, `button.btn-success`) ve yıkıcı onay (`button.btn-danger`) düğmelerine tek noktadan olay delegasyonuyla hover/odak dönen kenar parlaması, basış ışık dalgası ve tıklamada Aero Shards dilinde cam kırığı dağılması uygular (`danger` varyantında kırmızı kırıklar ve ince çatlak çizgisi).
- Açık kontrol için öznitelikler: `data-fx="confirm"`, `data-fx="danger"` veya efekti kapatmak için `data-fx="off"` (sohbet gönder oku `.chat-send-btn` ve ikincil/iptal butonları varsayılan olarak hariçtir).
- Efekt `preventDefault()` çağırmaz, işlemi veya form gönderimini asla geciktirmez; `position: fixed; pointer-events: none` geçici katmanda çalışıp temizlenir, aynı anda en çok 3 efekt sınırına, düşük donanımda (`hardwareConcurrency <= 4`) 6 kırık sınırına, `prefers-reduced-motion` erişilebilirlik tercihine ve `localStorage["ui-sounds"]` ses ayarına uyar.
- Şiddet ve süre ayarları `config/ui-fx.config.js` (`shardCount`, `lowPowerShardCount`, `duration`, `maxConcurrent`, `glow`, `enableSound`) dosyasından değiştirilebilir.

### 5. Kaldırılan `/etkilesim` ("Atış & Gökyüzü") Bölümü
- Eski `/etkilesim` sayfası, Meteors, Dart Rating ve Scroll Reveal kodları projeden tamamen çıkarılmıştır (Floating Dock, Orbital Loader, NexusSpring, Feedback Pill, Profil Kartı ve Sohbet korunmuştur).
- `/etkilesim`, `/tr/etkilesim` ve `/en/etkilesim` (alt yolları dahil) `HTTP 410 Gone` durum kodu, `X-Robots-Tag: noindex, nofollow` başlığı ve tema uyumlu sade bilgilendirme sayfası (`views/errors/410.ejs`) döndürür; `sitemap.xml` ve `robots.txt` listelerinden çıkarılmıştır.
- `node scripts/check-internal-links.js` tüm herkese açık sayfalardaki iç bağlantıları tarayarak kırık (`404/410/500`) bağlantı kalmadığını doğrular.

---

## 📸 Anılarımız (Anasayfa Infinite Moving Cards ve `/yonetim/anilar`)

Anasayfada **"Sunucuda En Çok Oynanan Oyunlar"** bölümünün hemen üstünde, girişsiz ziyaretçiler dahil herkese açık **Anılarımız** bölümü yer alır. Kartların içinde hiç yazı, rozet veya ikon bulunmaz; yalnızca fotoğraf ve kısa sessiz videolar tam kart yüzeyi kaplayacak biçimde saf Vanilla JS + CSS ile Nexus UI **Infinite Moving Cards** motoruyla akar.

### 1. Sınırlar, Kota ve Depolama
- **Kayıt Yeri:** `${RAILWAY_VOLUME_MOUNT_PATH}/gallery/` (`index.json` + `.bak`, `files/` ve içeriksiz 1 yıllık `audit.jsonl`).
- **Kotalar:** En fazla **50 öğe**, toplam **400 MB** depolama sınırı ve sunucu hacmi **%90** dolduğunda yeni yüklemeler güvenlik gereği durdurulur.
- **Dosya Limitleri:** Fotoğraf en fazla **3 MB** (istemcide uzun kenar `1280px` WebP/JPEG küçültme + sunucuda `<=4096px` ve JPEG EXIF temizliği), video en fazla **10 saniye** ve **12 MB** (MP4 veya WebM, kapak görseli `<=300 KB` zorunlu).
- **Sunucu Güvenliği:** Yükleme sırasında magic-byte doğrulaması (SVG, GIF, HTML, EXE ve uzantı-içerik uyuşmazlığı reddedilir), MP4 (`mvhd`) ve WebM (EBML `Info/Duration`) sunucu tarafı süre savunması, CSRF, tek kullanımlık idempotency anahtarı ve kullanıcı başına saatte **40 yükleme** hız sınırı uygulanır.
- **Herkese Açık Servis:** `GET /anilar/api/liste` (yalnızca güvenli alanlar, ETag/304) ve `GET/HEAD /anilar/dosya/:ad` (sıkı dosya adı deseni, `X-Content-Type-Options: nosniff`, `immutable`, `ETag`, `Last-Modified`, RFC 9110 uyumlu HTTP `Range 206/416` ve `If-Range` video akışı). `/robots.txt` içinde `Disallow: /anilar/` yer alır.

### 2. Oynatma Motoru, Adil Bütçe ve Dayanıklılık (`public/js/memories-belt.js`)
- **Orijinal / Kopya Eşitliği:** Kopya kartlar (`aria-hidden="true"`) yalnızca erişilebilirlik açısından gizlenir; ekranda göründüklerinde orijinal kartlarla **birebir eşit** oynatma hakkına sahiptir (artık poster'da donuk kalmazlar).
- **Aygıta Duyarlı Bütçe ve Adil Dağıtım:** Eşzamanlı video bütçesi sabit 3 değil, cihaza göre hesaplanır: **masaüstü 6**, **tablet 4**, **telefon 3**; düşük donanımda (`hardwareConcurrency <= 4` veya `deviceMemory <= 4`) 1 eksiltilir; `prefers-reduced-motion`, `navigator.connection.saveData` veya `2g/slow-2g` durumunda **0** (yalnızca poster) olur. Jetonlar iki sıra arasında dönüşümlü (**round-robin**) dağıtılır ve her aktif satır en az `ceil(bütçe / 2)` jetona hak kazanır.
- **Histerezis ve Ön Yükleme:** IntersectionObserver eşikleri `[0, 0.05, 0.2, 0.5]` ve yatay `+200px` kenar payıyla (`rootMargin`) çalışan toplu 200 ms planlayıcı jetonu `>= 0.2` görünürlükte verir, `< 0.05` altında bırakır ve verilen jetonu en az **3 saniye** tutar.
- **VideoSlot Durum Makinesi ve Takılma Kurtarma:** `idle / loading / playing / stalled / poster-only` durum makinesi tarayıcının `loop` özniteliğine güvenmez; `'ended'` olayında `currentTime = 0` + `play()` yapar. Her 1.5 saniyede çalışan bekçi (`watchdog`), 2 saniye ilerlemeyen videoda sırasıyla `seek(0.01) + play()`, `load() + play()` ve son çare `poster-only` (30 sn sonra yeniden deneme) uygular. `play()` reddi (ör. `NotAllowedError`) 3 ardışık başarısızlıkta karta zarar vermeden poster'a düşer ve Lightbox tıklaması her zaman açık kalır.
- **Compositor Kemer Animasyonu:** Sabit akış Web Animations API ile compositor iş parçacığında yürütülür; JS fizik (`hover` yumuşak duruş, tutup fırlatma, `skewX` eğilme) yalnızca etkileşim sırasında devreye girer.
- **Teşhis Yardımcısı:** `GALLERY_DEBUG=1` ortam değişkeniyle yalnızca hata ayıklama sırasında tarayıcı konsolunda `window.__galleryDebug(true)` kullanılabilir (üretimde kapalı ve gizlidir).

### 3. Yönetim Paneli (`/yonetim/anilar`), Video Kırpıcı ve Bakım Araçları
- **Yetki:** Yalnızca Discord oturumlu ve Bot API'den her istekte taze doğrulanan **Developer** veya **Yönetmenlik** rolleri erişebilir (ziyaretçiler, normal üyeler, Google üyeleri ve Community Official `404` alır).
- **Video Kırpma Editörü:** 10 saniyeden uzun, 12 MB'tan büyük veya `.mov` dosyalar için sunucuda `ffmpeg` veya ek npm paketi olmadan doğrudan tarayıcıda çalışan kırpma editörü (`<canvas>` + `canvas.captureStream(30)` + `MediaRecorder`) açılır (`1–10 sn` çift tutamaç, 12 karelik film şeridi, kapak karesi seçimi, odak noktası ve 3 kalite seçeneği: `1.2 / 2.5 / 4 Mbps`). Editör önce `video/mp4;codecs=avc1` kaydını dener; desteklenmiyorsa WebM'e düşer ve `public/js/webm-duration-fix.js` ile eksik EBML `Duration` + `Cues` başlıklarını otomatik yazar. Çıktı `12 MB`'ı aşarsa otomatik olarak 1 kalite kademesi düşürüp bir kez yeniden dener.
- **Bakım ve Denetim Betikleri:**
  - `node scripts/gallery-audit.js [klasor]` — Yüklü MP4/WebM dosyalarının `moov` (faststart), `fragmented`, `Duration` ve `Cues` durumunu raporlar.
  - `node scripts/gallery-fix-webm.js [klasor]` — Eski/süresiz WebM dosyalarının yedeğini alıp dosya adını değiştirmeden atomik olarak `Duration` + `Cues` ekler.
  - `node scripts/gallery-probe.js [--duration=60] [--mode=desktop|mobile|saveData|reducedMotion]` — Başsız tarayıcıda gerçek oynatma ve HTTP Range ölçümü çalıştırır.
- **Tarayıcı Gereksinimi:** Video kırpma ve yeniden kodlama için **masaüstü Chrome veya Edge** önerilir. `MediaRecorder` / `captureStream` desteklemeyen tarayıcılarda kırpma editörü net uyarı gösterir ve yalnızca `<=10 sn` ve `<=12 MB` MP4/WebM dosyalarının doğrudan yüklenmesine izin verir.

### 4. Minimal CSP Genişletmesi ve Gizlilik
- **CSP (`server.js`):** İstemci tarafı fotoğraf/video önizlemesi ve kırpma editörü `URL.createObjectURL` kullandığı için Helmet Content-Security-Policy başlığında yalnızca `img-src` listesine `'blob:'` eklenmiş ve `media-src: ["'self'", 'blob:']` tanımlanmıştır; başka hiçbir üçüncü taraf kaynağa izin verilmemiştir.
- **Gizlilik ve Kaldırma:** Yalnızca izinli veya oyun içi görüntüler yüklenmelidir (gerçek kişi yüzü veya çocuk içeren görüntülerde açık izin gerekir). Bölüm altındaki sade bildirim doğrudan `/yasal/kvkk-basvuru` sayfasına bağlanır.

---

## 🧹 Volume / Disk Temizlik Notu

> **Not:** Volume'daki eski veriler elle silinebilir (`data/warriors.json`, `data/warriors.json.bak`, `data/roblox-avatars-cache.json` ve varsa eski özel görseller). Bu dosyalara ait kodlar projeden tamamen kaldırılmıştır; uygulama açılışında veya çalışma zamanında bu dosyalar okunmaz ve yazılmaz.

---

## 📝 Birleşik Kayıt Sihirbazı, Yetenek Tabanlı Karar Sırası ve Google Onay Akışı

### 1. `/kayit` Sayfası Karar Sırası ve Bot Yetenek Kontrolü
1. **Oturum Yoksa:** Doğrudan giriş seçenekleri (Discord ve etkinse Google) gösterilir; **Bot API çağrısı yapılmaz**.
2. **Google Oturumu Varsa:**
   - `active` -> Bot çağrısı yapmadan **"Zaten üyesin ✅"** kartı (`/profil`, `/sohbet`).
   - `pending` / `rejected` / `expired` / `withdrawn` -> `/basvuru-durumu` ekranına yönlendirilir.
3. **Discord Oturumu Varsa:**
   - Önce oturumdaki rol/kayıt bilgisi (`isRegisteredMember`) kontrol edilir. Kayıtlıysa bot kapalı, 500 veya zaman aşımı veriyor olsa bile **hiçbir hata gösterilmeden "Zaten kayıtlısın ✅"** kartı açılır.
   - Kayıtsızsa `GET /api/capabilities` (60 sn pozitif, en çok 15 sn negatif önbellek) sorgulanır:
     - `401 / 403` -> Genel kullanıcı hatası + kısa hata kodu (`BOT_AUTH_401` / `BOT_AUTH_403`) + yalnızca yetkili/Developer için kimliksiz yapılandırma uyarısı.
     - Bot ulaşılamıyorsa -> **"Kayıt sistemine şu an ulaşılamıyor"** (`BOT_UNREACHABLE` / `BOT_TIMEOUT`).
     - Bot ulaşılabilir ve özellik listesinde `'games'` eksikse -> **"Bot Güncelleniyor / Kayıt Şu An Kullanılamıyor"**.
   - Bot sağlıklıysa `GET /api/register/status/:id` ile bekleyen/onaylı/reddedilmiş durumuna bakılır (bekleyen Discord başvuruları `/kayit/durum` üzerinden 15 sn'de bir canlı yoklanır).
   - **Oyun listesi (`GET /api/games`) yalnızca yeni kayıt formu gerektiğinde çekilir:** Stale-while-revalidate (taze **5 dk**, bayat **24 saat** boyunca hemen dönüp arka planda yeniler, negatif önbellek en çok **15 sn**) ve `config/games.config.js` yedeği ile form yine de açılır (küçük bilgilendirme notuyla).
4. **Menü ve Alt Bilgi:** Kayıtlı/aktif üyelerde sol menü ve alt bilgideki **"Kayıt Ol"** öğesi gizlenir (yerine **"Profilim"**; bekleyen Google başvurusunda **"Başvuru Durumu"** gösterilir).

### 2. Discord Davet Bağlantısı (`DISCORD_INVITE_URL`)
- `config/brand.config.js` içindeki `getDiscordInviteUrl()` tek kaynaktır; varsayılan değer `https://discord.gg/CK2davUCPp` olarak tanımlıdır.
- Yalnızca `https://discord.gg/...` veya `https://discord.com/invite/...` biçimleri kabul edilir. Geçersiz bir `DISCORD_INVITE_URL` ortam değişkeni girilirse yok sayılır, varsayılan adres kullanılır ve açılışta tek satır uyarı basılır.
- Site içi "Discord Sunucusu / Discord'a Katıl" bağlantıları (`/`, alt bilgi, `/kayit`, `not-registered`, `economy-gate`) artık `/davet?k=site` üzerinden yönlenir; `/davet/git` ise bu tek yardımcıdan okunan gerçek davet adresine `302` ile gider. JSON-LD `Organization.sameAs` doğrudan davet adresini kullanır.

### 3. Ortak Kayıt Sihirbazı ve `GOOGLE_SIGNUP_ASK_GENDER`
- Hem Discord (`/kayit`) hem Google (`/uye-ol` ve `/basvuru-durumu/yeniden-basvur`) tek ortak bileşeni kullanır: `views/partials/register-wizard.ejs` + `public/js/register-wizard.js`.
- Adımlar: `(0)` Yalnızca Google için yaş grubu ve ayrılmış rızalar (KVKK, Madde C, **Madde E**, Madde A/B, Genel Kurallar) → `(1)` Oyunlar → `(2)` Cinsiyet (Discord'da her zaman; Google'da yalnızca `GOOGLE_SIGNUP_ASK_GENDER=true` ise; varsayılan `false`) → `(3)` Anket (ad/takma ad, oyun kullanıcı adları, Roblox "Kontrol et") → `(4)` Özet ve gönderim.

### 4. Google Başvuru Yaşam Döngüsü, Outbox ve Durum Senkronu
- **Durumlar (`memberStore`):** `pending` | `active` | `rejected` | `withdrawn` | `expired` | `suspended` | `banned`.
- **Otomatik Üyelik Yok:** Google sihirbazı tamamlanınca üye `status: 'pending'` ve `applicationId: "ga_" + 24 hex` ile kaydedilir; Roblox seçiliyse claim başvuru anında alınır ve bota `POST /api/site-applications` (`X-Actor-Type: site-service`) gönderilir. Google e-postası ve Google adı yetkililere **ASLA** gönderilmez.
- **Atomik Outbox (`${RAILWAY_VOLUME_MOUNT_PATH}/members/outbox.jsonl`):** Bot kapalıysa veya `503 STAFF_CHANNEL_UNAVAILABLE` dönerse başvuru kuyruğa alınır, kullanıcıya *"Başvurun alındı, yetkililere iletiliyor"* gösterilir; **30 sn** tabanlı üstel geri çekilmeyle **24 saat** boyunca otomatik denenir. İletilince kuyruktan çıkar; 24 saat sonra hâlâ ulaşılamazsa kullanıcıya açık hata ve elle yeniden gönderim düğmesi (`POST /basvuru-durumu/tekrar-gonder`) sunulur.
- **Durum Senkronizasyonu (`services/siteApplicationSync.js`):** Arka plan zamanlayıcısı her **15 sn**'de bekleyen başvuruları en fazla 50'lik paketlerle `GET /api/site-applications?ids=...` üzerinden sorgular. Bot `404 UNKNOWN_APPLICATION` / `missing` dönerse başvuru **tek kez** otomatik yeniden gönderilir.
- **İstemci Yoklaması ve Kararlar:** `/basvuru-durumu` sayfası açıkken tarayıcı her **10 sn**'de `GET /api/basvuru-durumu` ucunu yoklar (SSE gerekmez):
  - `approved` -> Üyelik `active` olur (`approvedVia: 'discord_staff'`), 24 saatlik yeni üye sohbet sınırları onay anından itibaren başlar, `pw_remember` açılır ve "Hoş geldin" ile yönlendirilir.
  - `rejected` -> Yetkilinin yazdığı sebep **"Yetkili notu"** etiketiyle gösterilir; `nextApplyAt` (redden **24 saat** sonra) dolunca ön dolu sihirbazla yeniden başvuru açılır. **3. reddedişte (`rejectCount >= 3`)** doğrudan yeniden başvuru kapanır (`/bildir` veya `/yasal/kvkk-basvuru` yönlendirmesi).
  - `expired` (30 gün) / `withdrawn` (geri çekme) -> Roblox claim'i serbest bırakılır, yeniden başvuruya izin verilir.
- **Erişim Kapısı:** `pending` / `rejected` / `expired` / `withdrawn` Google üyeleri yalnızca `/basvuru-durumu`, `/kurallar`, `/yasal/*`, `/bildir`, çıkış ve herkese açık sayfalara erişebilir; `/sohbet`, `/profil`, `/sunucular` ve sohbet SSE akışı (`403 APPLICATION_NOT_ACTIVE`) kapalıdır. Mevcut `suspended`/`banned` akışları aynen korunur.
- **Grandfather Geçişi:** Bu sürümden önce oluşturulmuş tüm `active` Google üyeleri `approvedVia: 'legacy'` kabul edilir ve yeniden onay istenmez. Geri alınabilir geçiş betiği:
  - `node scripts/migrate-google-members.js` (ileri geçiş, idempotent)
  - `node scripts/migrate-google-members.js --rollback` (yedek anlık görüntüden geri alma)


## 💹 Pi_COİN Borsa Paneli (`/borsa`)

Botun sanal ekonomi motorunu (cüzdan, 24 kurgusal varlık, 9 şans oyunu) sitede canlı ve sade bir arayüzle sunan **tek** panel. Sol menüde yalnızca özel şeffaf WebP ikonlu **"Borsa"** öğesi görünür (bekleyen düello teklifi varsa yanında küçük canlı rozet çıkar); içinde yapışkan 5 sekme yer alır: Piyasa, Portföy, Oyunlar, Cüzdan, Sıralama (`#piyasa`, `#portfoy`, `#oyunlar`, `#cuzdan`, `#siralama`).

- **Açma/kapama:** `ECONOMY_ENABLED=true` (varsayılan **kapalı**). Kapalıyken `/borsa*` 404 döner, menüde görünmez. Bot tarafında ekonomi motoru (`tsb.piyade.bot`) hazır olmalıdır.
- **Erişim:** Yalnızca kayıtlı Discord üyeleri ve **aktif** Google üyeleri. Ziyaretçi, kayıtsız, askıdaki/yasaklı/bekleyen üyeler giremez. `noindex`, `robots.txt` Disallow, sitemap dışında.
- **Güvenlik:** Hesap kimliği (`X-Acting-Account`) her zaman sunucu oturumundan üretilir; tarayıcıdan gelen değer yok sayılır. Yalnızca beyaz listedeki uçlar vekillenir, her yazan istekte `Idempotency-Key`, CSRF zorunlu, hesap başına hız sınırı (yazma 40/dk, okuma 240/dk). Botun iç hata metinleri kullanıcıya sızmaz.
- **Canlı akış & Site içi bildirimler:** Site, bota tek SSE bağlantısı açar (`services/economySseBridge.js`); özel olaylar (`transfer.received`, `duel.offer`, `duel.update`, `duel.result`, `lottery.result`, `fill`) **yalnızca ilgili hesaba** iletilir. Üst bardaki 🔔 bildirim zili + açılır liste (satır içi `[Kabul]`/`[Reddet]` düello düğmeleri) + sağ altta Geri Bildirim Hapının üstünde süzülen toast yığını (`public/js/economy-notifications.js`) ve site geneli sol menü bekleyen düello rozeti (`public/js/economy-badge.js`) çalışır.
- **Sade Düzen, Merkezi Varlık Penceresi & Otomatik Emir Sihirbazı:** Büyük KPI şeridi ve kalıcı "Biliyor muydun?" kartı kaldırılmıştır ("Biliyor muydun?" yalnızca yükleme ekranındaki Orbital Loader içinde döner). Varlık tıklandığında ekranın ortasında yaylanarak açılan pencere (`max-width: 980px`, `max-height: 90vh`, mobilde tam ekran) ile grafik, Al/Sat, Pozisyonum ve 4 kartlı görsel **Otomatik Emir Sihirbazı** (Fiyat Düşünce Al, Fiyat Çıkınca Sat, Zararı Durdur, Kârı Al — canlı sade Türkçe cümle önizlemeli) açılır.
- **Banka Arayüzlü Cüzdan & Ortak Kişi Seçici:** Sanal banka kartı (`PİYADE BANKA`, süs `PYD XXXX XXXX XXXX` hesap no), 4 büyük hızlı işlem düğmesi, 7 günlük saf SVG gelir/gider grafiği, günlere ayrılmış `%100` Türkçe ekstre (`balanceAfter` dahil) ve Discord + aktif Google üyelerini birleştiren ortak kişi seçici (`public/js/ui-people-picker.js`, `/borsa/api/directory` & `/directory/lookup`, Google e-posta/gerçek ad/fotoğraf asla sızmaz).
- **Tam Türkçeleştirme Sözlükleri:** 22 bot sektörü, 3 risk kademesi ve `historyMapper.js`'nin 26 hareket türü hem `public/js/economy-app.js` hem `locales/{tr,en}.json` içinde eksiksiz eşlenmiştir; bilinmeyen türler `"Diğer İşlem"` olarak düşer ve geliştirici konsoluna uyarı yazar.
- **Oyunlar (9 Oyun, Sıfır İstemci RNG & Özel Tuval/Ses Motorları):**
  - **Ortak Ses Motoru (`public/js/game-sound.js`):** Saf Web Audio API ile roket fırlatma/patlama/çekilme, çark tık sesi, 3D para çınlaması, slot makara sesi, kazıma folyo hışırtısı ve zafer akorlarını üretir (`localStorage["ui-sounds"] === "off"` ve panel ses düğmesine uyar; istemci `Math.random` kullanmaz).
  - **Taç Roketi (`public/js/rocket-canvas.js`):** Çarpan eğrisinin ucunda tam teğet açısıyla dönen gümüş-mor taçlı roket, alev/duman parçacıkları, paralaks yıldız tozu, yeşil→turuncu→kırmızı eğri geçişi, patlamada şok halkası + kıvılcım saçılması ve çekilmede yeşil hızlanma izi.
  - **Taç Çarkı (`public/js/wheel-canvas.js`):** Bot kataloğundaki kesin **48 dilimli** bahisli (`wheel.layout`) ve günlük bedava (`freeWheel.layout`) yerleşimi tek kalıcı tuvalde çizer. Kümülatif açı formülü (`desiredMod = (360 - (sliceIndex + 0.5) * (360/N) + jitterDeg) mod 360`, `|jitterDeg| <= 0.30 * sliceArc`) her dönüşte kaldığı açıdan saat yönünde 5–7 tur devam eder, bitince durduğu açıda kalır, geri sarmaz ve her dilim geçişinde ibre sekmesi + tık sesi üretir.
  - **Haftalık Piyango:** Üstte 3 adımlı "Nasıl Çalışır?" şeridi, dairesel geri sayım halkası, canlı havuz/katılımcı sayısı, en az 3 bilet devretme kuralı, tek katılımcı `%100` açıklaması, bilet satın alınca animasyonlu onay kartı (`#0001, #0002...`), "Biletlerim" listesi ve `GET /borsa/api/lottery/me` üzerinden açılır **"Geçmiş Çekilişlerim"** bölümü.
  - **Yazı-Tura:** Çift yüzlü (YAZI: `Pi_COİN` + `π`; TURA: Taç) 3D para, sunucu `face` eşleşmesi, renkli sonuç metni ve son 10 atış geçmişi.
  - **Piyade Slot:** 3 dikey makara şeridi (28 sembol), yüksek hız bulanıklığı ve **1.2s / 1.9s / 2.6s** sıralı duruş (yapay son makara gerilimi yok).
  - **Piyade Kazı Kazan (`public/js/scratch-ticket.js` & `scripts/process-ticket.js`):** `assets-source/kazi-kazan/bilet.webp` (571×1024) kaynağındaki sol barkod, alt barkod, "18+", "PRIZE 1" ve "SERIAL" damgaları ek npm paketi olmadan başsız Chrome Canvas 2D (`node scripts/process-ticket.js`) ile temizlenip `public/img/economy/kazikazan/{ticket-bg,ticket-bg-2x,foil-cell}.webp` olarak üretilir. Ölçülen 3×3 yüzde hücre koordinatları (`SCRATCH_TICKET_LAYOUT`) `config/economy.config.js` içindedir (`col 0: %14.2–14.4`, `col 1: %40.5–41.0`, `col 2: %67.4`, `row 0..2: %44.7 / %57.1 / %70.2`, alt panel `%84.2`). İlk kazımada sunucudan hücre sembolü istenir (açılmamış semboller istemcide bulunmaz), `%55` kazınınca otomatik açılır, altta canlı `Pi_COİN` + Kraliyet Çarpanı şeridi ve bot kataloğundan dinamik açılır **Ödül Tablosu** yer alır.
  - Tarayıcı hiçbir oyun sonucu üretmez (`Math.random` / `getRandomValues` yok); tüm sonuçlar sunucudan gelir ve "Kanıt" penceresiyle doğrulanabilir.
- **Site Geneli Özel Form Bileşenleri:** `public/js/ui-collapse.js` (animasyonlu açılır kartlar), `public/js/ui-number.js` (tarayıcı sayı okları gizli, temalı `−`/`+` düğmeleri, Shift ×10, basılı tutunca hızlanma), `public/js/ui-select.js` (cam açılır liste, Türkçe harf duyarsız yazarak arama, mobilde alt çekmece). Hariç tutmak için `data-ui="off"`. `scripts/check-native-controls.js` tarafından denetlenir.
- **Özel Ekonomi İkonları (`scripts/process-economy-icons.js`):** `assets-source/economy-icons/` altındaki 5 kaynak görselin (`piyasa`, `portfoy`, `oyunlar`, `cuzdan`, `siralama`) sahte dama zeminini ek npm paketi olmadan başsız Chrome Canvas 2D ile temizleyip `public/img/economy/` içine `512/256/128/64px` şeffaf WebP olarak üretir (`node scripts/process-economy-icons.js`).
- **Yasal:** `/yasal/ekonomi-kurallari` (**v1.1** — 9 oyun, yaş uygunluğu ve ayrıntılı sorumlu oyun kuralları dahil; alt bilgiye eklenmez, `/borsa` alt şeridinden bağlanır). KVKK v1.6, Gizlilik v1.6, Açık Rıza v1.3 (Madde F).
- **Testler:** `node --test tests/economyPanel.test.js tests/economyPolish.test.js tests/economyGamesUpgrade.test.js`.


## 🧑‍🤝‍🧑 Ortak Avatar Bileşeni (`ui-avatar`), Kaldırılan Mola ve İflas Arayüzü

### 1. Ortak Avatar Bileşeni
Sitedeki tüm profil fotoğrafları tek bir bileşenden çizilir; böylece fotoğraflar artık birbirine geçmez.

- **Sunucu tarafı (EJS):** `<%- include('partials/ui-avatar', { src, name, size: 'md', ring: true, statusDot: false, decorative: true }) %>`
- **İstemci tarafı (JS):** `UiAvatar.renderHtml({ src, name, size: 'sm' })` veya `UiAvatar.createElement({...})` (`public/js/ui-avatar.js`).
- **Boyutlar:** `xs` 24, `sm` 32, `md` 40, `lg` 56, `xl` 96 px (sabit, kare, taşmaz).
- **Yedek:** Fotoğraf yoksa veya yüklenemezse otomatik baş harf/simge gösterilir (görsel ve yedek asla birlikte görünmez).
- **Halka:** Kapsayıcının İÇİNDE çizilir, yerleşimi etkilemez. Bilinçli üst üste dizme yalnızca `.avatar-stack` içinde yapılır.
- **Koruma:** `node scripts/check-avatars.js` (ve `npm run verify:clean` içinde 7. adım) bileşen dışı `<img ... avatar>` ve negatif margin/inset kurallarını yakalar. `tests/avatar-overlap.test.js` gerçek başsız Chrome ile tüm yüzeylerde çakışma olmadığını ölçer.

### 2. Kaldırılan Mola ve Günlük Kayıp Çubuğu
Borsa › Oyunlar'da "Mola Ver", mola geri sayımı, 3 tur hatırlatması, varsayılan günlük kayıp çubuğu ve `%25` bahis üst sınırı tamamen kaldırıldı (`POST /borsa/api/break` artık yok). Bahis üst sınırı artık yalnızca cüzdan bakiyesidir; çipler `%25 / %50 / Hepsi` bakiyeye göre çalışır. İsteğe bağlı "Oyun Ayarlarım" (kendi günlük limitin) yalnızca bot `selfLimit.enabled` ise görünür.

### 3. İflas Arayüzü
Cüzdan, oyunun en düşük bahsinin altına düşünce oyun kartları solmaz; "Masayı Aç" masada bahis yerine **İflas Kartı** gösterir (`Günlük Maaşını Al`, `Yardım Paketi`, `Portföyüme Git`) ve başlıkta küçük "İflas" çipi çıkar. Bakiye yeterli olunca kart ve çip canlı olarak kendiliğinden kalkar. Yasal metinler (`ekonomi-kurallari` v1.2, `gizlilik-politikasi` ve `kvkk-aydinlatma` v1.8) buna göre güncellendi.

---

## 📣 Keşif, Davet Sayacı, Rehberler, Videolar ve SEO

### 1. Davet Sayfası (`/davet`) ve Kaynak Kodları (`?k=`)
- Dış platformlarda paylaşacağınız bağlantıyı `https://piyade-team-tsb.up.railway.app/davet?k=<kaynak>` biçiminde verin.
- Desteklenen kaynak kodları (`services/inviteStats.js`): `youtube`, `instagram`, `tiktok`, `reddit`, `x`, `disboard`, `topgg`, `discordscom`, `google`, `bing`, `site`, `shopier`, `roblox`, `steam`, `forum`, `arkadas`, `diger`. (Bilinmeyen veya boş kodlar otomatik `diger` sayılır.)
- **Gizlilik:** Kişisel veri tutulmaz (IP adresi, çerez veya kullanıcı kimliği saklanmaz). Bot ve önizleme istekleri sayılmaz; aynı IP için geçici bellek (RAM) üzerinde dakikada 60 istek sınırı vardır ve her dakika sıfırlanır. Günlük toplamlar `${RAILWAY_VOLUME_MOUNT_PATH}/invite-stats.json` (yerelde `.data/invite-stats.json`) dosyasında en fazla 400 gün saklanır.
- **Yönetim ekranı:** Yalnızca **Developer** rolü (taze Bot API rol kontrolü ile; diğer herkese `404`) `/yonetim/davet-istatistik` sayfasından son `7`, `30` ve `90` günün (`?g=7|30|90`) görüntüleme, tıklama ve dönüşüm yüzdelerini görebilir.

### 2. Anasayfa "Videolarımız" Bölümüne Yeni Video Ekleme
- Dosya: `content/videos.json` (varsayılan `[]` — boşken anasayfada bölüm **hiç görünmez**).
- Yeni video eklemek için diziye aşağıdaki biçimde bir kayıt ekleyin (en yeni 6 video otomatik listelenir, tarih olarak `uploadDate` kullanılır):
  ```json
  [
    {
      "id": "YOUTUBE_VIDEO_ID",
      "title": "Video Başlığı",
      "uploadDate": "2026-12-19",
      "description": "Kısa video açıklaması"
    }
  ]
  ```
- Sayfada YouTube iframe/oynatıcısı **kullanılmaz** (üçüncü taraf çerez/betik yok); yalnızca `https://i.ytimg.com/vi/<id>/hqdefault.jpg` küçük resmi ve YouTube'a açılan bağlantı gösterilir. Eklenen her video için anasayfa JSON-LD grafiğine otomatik `VideoObject` eklenir.

### 3. `/llms.txt`, `/rehber` ve `/medya-kiti`
- **`/llms.txt`:** `content/llms.txt` dosyasını `text/plain; charset=utf-8` olarak 1 saat önbellekle sunar; `sitemap.xml` içine eklenmez.
- **`/rehber`:** `content/rehber/tr/*.md` dosyalarını (ön bilgi: `title`, `description` en fazla 160 karakter, `date`, `updated`) okur; her makale için `Article`, `BreadcrumbList` ve 3 soruluk `FAQPage` JSON-LD üretir ve `sitemap.xml`'e `<lastmod>` (`updated`) ile ekler.
- **`/medya-kiti`:** Kısa/orta/uzun tanıtım metinleri, `public/img/brand/` altındaki logo indirme bağlantıları, `public/css/theme.css` değişkenlerinden otomatik okunan HEX marka renkleri, kullanım kuralları ve `LEGAL_EMAIL` tanımlıysa iletişim e-postasını gösterir.

### 4. Google Search Console ve Bing Webmaster Tools Doğrulaması
- **Google:** Railway Variables (veya `.env`) içine `GOOGLE_SITE_VERIFICATION=<kod>` ekleyin. Yalnızca herkese açık (`!noindex`) sayfalarda `<meta name="google-site-verification" content="...">` etiketi üretilir.
- **Bing:** `BING_SITE_VERIFICATION=<kod>` ekleyin. Yalnızca herkese açık sayfalarda `<meta name="msvalidate.01" content="...">` etiketi üretilir.
- İki araçta da site haritası olarak `${BASE_URL}/sitemap.xml` adresini gönderin. `robots.txt` arama ve yapay zeka tarayıcılarına açıktır; özel rotalar (`/yonetim`, `/profil`, `/auth`, `/sohbet`, `/borsa`, `/davet/git` vb.) kapalıdır.
