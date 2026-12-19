---
title: KVKK Aydınlatma Metni
version: 1.8
lastUpdated: 2026-12-19
---

# Kişisel Verilerin Korunması Kanunu (KVKK) Aydınlatma Metni

6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") uyarınca, **Piyade World (Piyade Dünyası)** web portalı ({{SITE_URL}}) ve bağlı Discord topluluk botu üzerinden işlenen kişisel verileriniz hakkında sizi sade ve şeffaf biçimde bilgilendirmek amacıyla bu aydınlatma metni hazırlanmıştır.

## 1. Veri Sorumlusunun Kimliği ve İletişim Bilgileri

| Bilgi | Değer |
| --- | --- |
| Veri Sorumlusu Adı / Unvanı | {{LEGAL_CONTROLLER_NAME}} |
| Açık Adres | {{LEGAL_ADDRESS}} |
| E-posta | {{LEGAL_EMAIL}} |
| Telefon | {{LEGAL_PHONE}} |
| KEP Adresi | {{LEGAL_KEP}} |
| Ticaret Sicil / MERSİS No | {{LEGAL_REGISTRY_NO}} |
| Vergi Dairesi / Vergi No | {{LEGAL_TAX_NO}} |
| VERBİS Kayıt Durumu | {{LEGAL_VERBIS_STATUS}} |

## 2. İşlenen Kişisel Veri Kategorileri (Gerçek Sistem Akışı)

Web sitesi Discord üyeleri için bağlı Discord botunun dahili REST API’sini kullanır; Discord hesabı olmadan "Google ile devam et" seçeneğiyle doğrudan üye olan kullanıcıların kayıtları ise kalıcı sunucu hacminde (`members/`) atomik olarak saklanır. Gerçek sistem kodumuza göre işlenen veri kategorileri şunlardır:

- **Discord Kimlik ve Oturum Verileri:** Discord OAuth2 (`identify` kapsamı — e-posta talep edilmez) ile alınan Discord kullanıcı kimliği (ID), kullanıcı adı, görünen ad, profil görseli bağlantısı ve sunucu rol/yetki bilgileri. OAuth erişim anahtarı (`access_token`) oturumda saklanmaz ve tarayıcıya gönderilmez.
- **Google ile Giriş ve Yetkili Onaylı Site Üyeliği Verileri:** Google OpenID Connect (`openid email profile`, PKCE S256 ve JWKS imza doğrulaması) ile alınan benzersiz Google kimliği (`sub`), doğrulanmış e-posta adresi ve Google hesap adı; üyelik sihirbazında beyan ettiğiniz yaş grubu (13–17 için veli/vasi izni beyanı), takma ad, seçtiğiniz oyunlar ve oyun kullanıcı adları (varsa doğrulanmış Roblox kimliği/avatarı), ayrı rıza onay kayıtları ve gizlilik tercihleri. Yeni Google başvurularında yalnızca **takma ad, oyun kullanıcı adları, yaş grubu ve Roblox doğrulama bilgileri** onay-red incelemesi için Discord sunucusundaki yetkili kayıt onay kanalına iletilir; **Google e-posta adresiniz ve Google adınız yetkililere ve diğer üyelere ASLA gösterilmez; Google profil fotoğrafınız (`picture`) hiçbir zaman alınmaz ve saklanmaz.** Ret halinde yetkilinin yazdığı red sebebi başvuru durum ekranında ("Yetkili notu") size gösterilir; karar verilen başvuru kayıtları bot tarafında **30 gün sonra otomatik silinir**. İsteğe bağlı olarak Google hesabınızı mevcut Discord hesabınıza kalıcı biçimde bağlayabilirsiniz.
- **Discord Topluluk Kayıt, Roblox Doğrulama ve Dil Tercihi Verileri (Bot):** Kayıt başvurusunda beyan edilen ad/takma ad, cinsiyet seçimi, seçilen oyunlar ve oyun kullanıcı adları (`Roblox`, `CS2`, `Zula`, `Minecraft` — en çok 4 oyun), herkese açık Roblox API’lerinden doğrulanan Roblox kimliği/kullanıcı adı/profil bağlantısı/hesap yaşı/avatar bilgisi (giriş veya çerez kullanılmaz), Discord ve site arasında Roblox tekilliğini koruyan `siteRobloxClaims` eşleşmesi ve dil tercihi (`/dil`, `localeHints`). Oyun kullanıcı adlarınız, yalnızca açık rızanız ve gizlilik ayarınız açık olduğu sürece site sohbet profilinizde diğer kayıtlı üyelere gösterilir.
- **Küfür / Argo Algılama Verileri (Bot):** Sunucu kanallarında yazılan veya düzenlenen mesajlar (komutlar, botlar, log kanalı ve kayıtlı Piyade AI alt başlıkları hariç) önce yerel filtreden geçer. Yerel filtrede yakalanmayan ve en az 4 karakter içeren temizlenmiş metnin **en fazla ilk 800 karakteri** (etiketler, özel emojiler ve bağlantılar temizlenerek; kullanıcı ID’si ve kanal bilgisi olmadan) `GEMINI_API_KEY` aktifse Google Gemini API’sine sınıflandırma için gönderilebilir. Mesaj silinmez; bot veritabanında yalnızca kullanıcı bazlı toplam ihlal sayacı ve son tarih (`profanityStats`), Discord küfür log kanalında ise mesajın en fazla 1.000 karakterlik kopyası tutulur.
- **Oyun Etkinliği, Ses Süresi ve Otomatik Ses Aktarımı Verileri (Bot):** Yalnızca Discord `Presence Intent` üzerinden görünen canlı `Playing` durumu okunarak (bilgisayar taraması/Roblox oturumu YOK) onaylı oyun aktiflik rolleri, 10 sn iptal edilebilir geri sayımla oyun ses kanalına otomatik aktarma/Salon 1’e dönüş, mobil `/oyun` günlük rolleri (TSİ 00:00’da temizlenir) ile **yalnızca bulunulan takvim ayına ait** toplam oyun süresi (`activityStats`) ve ses kanalı toplam süresi (`activityVoice`, AFK ve özel oda lobisi hariç) işlenir. Kişisel oyun/ses zaman çizelgesi tutulmaz; takibini kapatan (`tracking: false`) veya sunucudan ayrılan üyelerin aylık süreleri derhal silinir.
- **Günlük Özel Oda Verileri (Bot):** Yetkililerin oluşturduğu günlük özel ses odaları için kanal ID’si, oda sahibi ID’si, oda adı, oluşturulma zamanı, o gün onaylanan kullanıcı ID’leri ile 15 dk ömürlü katılma istekleri ve 10 dk ömürlü lobi yönlendirme kayıtları.
- **Discord Uyarı, Kanıt ve Yönetim Denetim Kayıtları (Bot):** Sözlü/resmi disiplin uyarıları (`M1–M13`, `D1–D3`, `Y1–Y5`), ceza puanı/kademe özetleri, Discord uyarı log kanalına (`WARNING_LOG`) eklenen kanıt görselleri, `/kayıt-düzenle` son düzenleme üstverisi (`lastEditedAt`/`lastEditedBy`) ve Discord kayıt düzenleme / web panel denetim logları (`REGISTRATION_EDIT_LOG`, `WEB_AUDIT_LOG`), site geri bildirimleri (`feedback`).
- **Piyade AI Teknik Üstveri ve İşleme Verileri (Bot — İsteğe Bağlı):** Yalnızca Piyade AI gizli alt başlığını kullanan üyelerin yazdığı mesajlar (en çok 2.000 karakter + son 24 mesaj bağlamı) ve yetkili tarafından açılırsa görsel istemleri yanıt üretmek amacıyla Google Gemini API’sine iletilir. **Bot sohbet içeriklerini ve üretilen görselleri kendi veritabanında saklamaz**; veritabanında yalnızca alt başlık üstverisi (`threadId`, `ownerId`, tarihler, mesaj sayısı), ilk kullanım onayı (`version`, `at`), kötüye kullanım sayacı/geçici yasak (`bans`) ve kimliksiz günlük sayaçlar (`dailyCounters`) tutulur.
- **Site Genel Sohbet, Birebir Sohbet ve Moderasyon Verileri (`CHAT_ENABLED` açıkken):** Kayıtlı üyeler arasındaki özel sohbet ve zorunlu Genel Sohbet mesajları, yüklenen ek dosyalar (JPEG fotoğraflardaki EXIF/konum üstverileri sunucuya yazılmadan önce otomatik temizlenir), sohbet tercihleri (profil halkası, engellenen üyeler, oyun adı görünürlüğü), rapor veya yerel otomatik metin filtresi sonucu açılan vaka anlık görüntüleri, yaptırım ve içeriksiz denetim kayıtları.
- **Site (Google) Üyeleri Uyarı ve Yaptırım Kayıtları:** Doğrudan Google ile kayıtlı site üyelerine yetkili tarafından verilen resmi veya sözlü uyarı kayıtları (kural kodu, puan/kademe, gerekçe, uygulanan sohbet susturma / 7 günlük hesap askısı / kalıcı yasak yaptırımları, kalıcı yasakta tek yönlü `googleSub` özeti), yalnızca yetkililerin görebildiği kanıt görselleri (`warnings/evidence/` — üyelere gösterilmez) ve gerekçe/kanıt içermeyen denetim kayıtları.
- **Oturum, Çerez ve Tarayıcı Depolama Verileri:** Zorunlu oturum çerezi (`piyade.sid`), Google site üyeleri için 90 günlük döndürülen "beni hatırla" çerezi (`pw_remember` — sunucuda yalnızca belirteç özeti ve cihaz etiketi tutulur, en fazla 5 cihaz), dil tercihi çerezi (`lang`) ile arayüz tercihleriniz (`localStorage` / `sessionStorage`). Ayrıntılı tablo [Çerez Politikası](/yasal/cerez-politikasi) sayfasındadır.
- **İşlem Güvenliği ve Hata Kayıtları:** Hız sınırlayıcı (rate limiter) için yalnızca geçici bellek (RAM) üzerinde tutulan IP sayaçları (diske yazılmaz) ve teknik arıza takibi için gizli anahtarları maskelenmiş hata kodları.
- **KVKK Başvuruları ve İhlal Bildirimleri:** [KVKK Başvuru Formu](/yasal/kvkk-basvuru) veya [İhlal Bildirim Sistemi](/bildir) üzerinden gönderdiğiniz ad/iletişim bilgileri, açıklamalar, kanıt görselleri ve takip kodları.
- **Anılarımız Bölümü (Anasayfa Medya Şeridi):** Anasayfada herkese açık olarak gösterilen ve yalnızca yetkili yönetim (Developer/Yönetmenlik) tarafından yüklenen oyun içi veya izinli fotoğraf/kısa videolar (`gallery/files/`, JPEG EXIF üstverisi temizlenir). Gerçek kişi yüzü veya reşit olmayan birey içeren görüntüler yalnızca açık izinle yayınlanır; bu bölümdeki bir görüntünün kaldırılmasını [KVKK Başvuru Formu](/yasal/kvkk-basvuru) ile her zaman talep edebilirsiniz.
- **Davet Sayfası Kaynak Sayacı (`/davet`, `/davet/git`) — Kişisel Veri İçermez:** Yalnızca gün ve kaynak kodu başına toplam görüntüleme ve tıklama sayısı tutulur (`invite-stats.json`, bot/önizleme istekleri hariç); IP adresi, çerez veya kullanıcı kimliği saklanmaz ve anonim ziyaretçiye çerez yazılmaz. Hız sınırlama (60 istek/dk) yalnızca geçici bellekte (RAM) tutulur ve her dakika temizlenir.
- **Anasayfa "Videolarımız" Küçük Resimleri:** Video listesi (`content/videos.json`) dolu olduğunda, video küçük resimleri doğrudan Google/YouTube sunucularından (`i.ytimg.com`) yüklenir ve bu istek nedeniyle ziyaretçinin IP adresi Google/YouTube sunucularına iletilir (YouTube iframe/oynatıcı veya üçüncü taraf çerez/betik kullanılmaz).
- **Pi_COİN Sanal Ekonomi, Kurgusal Borsa ve Şans Oyunları Verileri (Bot + Site `/borsa`, `ECONOMY_ENABLED` açıkken):** Gerçek para değeri bulunmayan sanal puan (**Pi_COİN**) cüzdan bakiyesi, kurgusal 24 varlık alım-satım/emir/portföy hareketleri, sanal puanlı 9 şans oyunu oturumu ve doğrulanabilir rastgelelik (Provably Fair) kayıtları, yalnızca üyenin isteğe bağlı olarak belirlediği kendi günlük net kayıp limiti tercihi (varsayılan kapalı), sıralama gizlilik tercihi (Madde F) ve web paneli ilk kullanım kuralları onay kaydı (`economy-ui/terms-acceptance.json`). **Gerçek para, banka/kart bilgisi veya ödeme işlemi ASLA işlenmez.** Ayrıntılar [Sanal Ekonomi ve Borsa Kuralları](/yasal/ekonomi-kurallari) sayfasındadır.

## 3. Kişisel Verilerin İşlenme Amaçları

- Topluluk üyeliği (Discord veya Google site üyeliği) ve oyun bazlı kayıt süreçlerinin yürütülmesi, Roblox hesap benzersizliğinin korunması, kayıt düzenleme denetiminin sağlanması ve Discord sunucu rollerinin senkronize edilmesi,
- Sunucu sohbet güvenliğinin sağlanması (küfür/argo algılama, uyarı ve disiplin mekanizmaları, kötüye kullanım, telif hakkı ve yasa dışı içerik bildirimlerinin incelenmesi),
- Oyun etkinliği aktiflik rollerinin, aylık oyun/ses istatistiklerinin, otomatik ses kanalı aktarımının ve günlük özel ses odalarının işletilmesi,
- İsteğe bağlı Piyade AI yapay zeka sohbet yardımcısının (ilk kullanım onayı ve güvenlik sınırları içinde) sunulması,
- Site içi Genel Sohbet ve birebir özel sohbet hizmetinin, dosya paylaşımının ve güvenlik önlemlerinin (yeni üye 24 saatlik dosya/bağlantı sınırı dahil) yürütülmesi,
- Gerçek para değeri olmayan Pi_COİN sanal topluluk ekonomisinin, kurgusal borsa simülasyonunun, isteğe bağlı kişisel limit tercihinin ve isteğe bağlı sıralama görünürlüğünün yürütülmesi,
- Oturum güvenliğinin, CSRF korumasının, çalınma tespitli hatırlama çerezinin ve kötü niyetli trafik/spam engellemesinin sağlanması,
- KVKK kapsamındaki bilgi, erişim, düzeltme ve silme başvurularının yasal süresi içinde yanıtlanması ve yetkili kamu kurumlarından gelebilecek yasal yükümlülüklerin yerine getirilmesi.

## 4. Kişisel Verilerin İşlenmesinin Hukuki Sebepleri (KVKK m.5)

> **Not:** Aşağıdaki KVKK m.5 hukuki sebep eşleştirmeleri taslak çalışma çerçevesindedir; her bir veri işleme faaliyeti için **hukuki doğrulama gerekli** olup yayına çıkmadan önce hukuk danışmanı tarafından onaylanmalıdır.

| Veri İşleme Faaliyeti | Öngörülen KVKK m.5 Hukuki Sebebi | Durum |
| --- | --- | --- |
| Discord/Google OAuth girişi, oturum ve `pw_remember` yönetimi, zorunlu çerezler | KVKK m.5/2-(c) Sözleşmenin kurulması veya ifası / m.5/2-(f) Meşru menfaat | *Hukuki doğrulama gerekli* |
| Oyun bazlı kayıt, Roblox doğrulama, dil tercihi ve topluluk profili yönetimi | KVKK m.5/2-(c) Hizmetin ifası | *Hukuki doğrulama gerekli* |
| Discord oyun etkinliği, ses süreleri, otomatik ses aktarma ve günlük özel odalar | KVKK m.5/2-(c) Hizmetin ifası / m.5/2-(f) Meşru menfaat (takip isteğe bağlı kapatılabilir) | *Hukuki doğrulama gerekli* |
| Pi_COİN sanal cüzdan, kurgusal borsa işlemleri, şans oyunu oturumları ve isteğe bağlı kişisel limit tercihi (`ECONOMY_ENABLED` açıkken) | KVKK m.5/2-(c) Topluluk eğlence hizmetinin ifası / m.5/2-(f) Oyun bütünlüğü ve kötüye kullanım önleme meşru menfaati | *Hukuki doğrulama gerekli* |
| Küfür/argo yerel ve YZ algılayıcı, uyarı/disiplin kayıtları ve yönetim denetim logları | KVKK m.5/2-(f) Topluluk güvenliği meşru menfaati / yurt dışı YZ katmanı için KVKK m.9 değerlendirmesi | *Hukuki doğrulama gerekli* |
| Hız sınırlama (RAM IP), CSRF ve güvenlik günlükleri | KVKK m.5/2-(ç) Hukuki yükümlülük ve m.5/2-(f) Meşru menfaat | *Hukuki doğrulama gerekli* |
| KVKK başvuruları ve yasal ihlal/telif bildirimlerinin işlenmesi | KVKK m.5/2-(ç) Hukuki yükümlülük ve m.5/2-(e) Hakkın tesisi/korunması | *Hukuki doğrulama gerekli* |
| Sohbet vaka incelemesi (Madde A), sohbet oyun adı görünürlüğü (Madde B), yurt dışı aktarım (Madde C), Piyade AI mesajlarının Google Gemini’ye gönderilmesi (Madde D), Google başvuru bilgilerinin Discord yetkilileriyle paylaşılması (Madde E) ve Pi_COİN borsa sıralamasında takma ad görünürlüğü (Madde F) | KVKK m.5/1 Açık rıza (ve/veya yurt dışı aktarım için KVKK m.9 mekanizması) | *Hukuki doğrulama gerekli* |

## 5. Kişisel Verilerin Aktarılması, Yurt Dışına Aktarım ve Discord’un Veri Sorumluluğu

Kişisel verileriniz üçüncü kişilere satılmaz veya reklam amacıyla paylaşılmaz. Hizmetin teknik olarak çalışabilmesi için sınırlı ve amaca bağlı aktarımlar şu taraflara yapılabilir:

- **Bulut Barındırma Sağlayıcısı (Railway):** Web sitesi, Discord botu, kalıcı disk hacmi (Volume) ve hata günlükleri yurt dışındaki sunucularda barındırılabilir.
- **Discord (Discord Inc.):** OAuth2 kimlik doğrulaması, rol/kanal/alt başlık yönetimi ve profil/sunucu görselleri (`cdn.discordapp.com`) için teknik çağrılar yapılır. **Discord’un Kendi Veri Sorumluluğu:** Sunucudaki mesajlar, özel odalar, kayıt alt başlıkları, Piyade AI gizli alt başlıkları ve log kanalları Discord platformunda durur; Discord bu veriler bakımından kendi gizlilik politikası kapsamında bağımsız veri sorumlusudur.
- **Google (Google LLC):**
  - "Google ile devam et" OpenID Connect kimlik doğrulaması (`oauth2.googleapis.com` / JWKS), yazı tipi yüklemesi (`fonts.googleapis.com` / `fonts.gstatic.com`) ve anasayfa "Videolarımız" bölümü dolu olduğunda YouTube video küçük resmi yüklemesi (`i.ytimg.com` — IP adresi iletilir; iframe/çerez yok),
  - **Google Gemini Yapay Zeka Hizmeti (`generativelanguage.googleapis.com`):** (1) Sunucu küfür/argo algılayıcısının isteğe bağlı 2. katmanında yerel filtreden geçen temizlenmiş mesajların en fazla ilk 800 karakteri (kullanıcı kimliği olmadan), (2) İsteğe bağlı **Piyade AI** sohbetinde yazdığınız mesajlar (ve yetkili açarsa görsel istemleri) yurt dışında bulunabilen Google sunucularına aktarılır.
- **Roblox (Roblox Corporation):** Kayıt ve profil doğrulama sırasında herkese açık Roblox API’lerine (`users.roblox.com`, `friends.roblox.com`, `thumbnails.roblox.com` / `rbxcdn.com`) sınırlı sorgu yapılır (Roblox girişi veya çerez kullanılmaz).
- **Yetkili Kamu Kurumları:** Yalnızca kanunen zorunlu ve usulüne uygun resmi talep halinde.

Yurt dışına aktarımların KVKK m.9 kapsamındaki güncel hukuki dayanağı (standart sözleşme, yeterlilik veya açık rıza) ayrıca [Açık Rıza Metni](/yasal/acik-riza) sayfasında ayrı maddeler (Madde C ve Madde D) olarak sunulmaktadır *(hukuki doğrulama gerekli)*.

## 6. Piyade AI (Yapay Zeka Sohbet Yardımcısı) Özel Aydınlatması

- **İşlenen Veri ve Aktarım:** Discord’daki kişiye özel Piyade AI gizli alt başlığında yazdığınız metinler (en çok 2.000 karakter, konuşma bağlamı olarak son 24 mesaj / 36.000 karakter) ve yetkili tarafından görsel üretimi açılırsa (varsayılan kapalı) görsel istemleri, yanıt üretilmesi için **Google Gemini API**’ye gönderilir. Disiplin/uyarı rolleri, renk rolleri ve bot rolleri modele verilmez.
- **Görünürlük:** Gizli alt başlık diğer normal üyelere kapalıdır; **ancak Discord’un izin modeli gereği sunucu yöneticileri ve yetkili roller gizli alt başlıkları görebilir**.
- **Bot Tarafında Saklanmayan ve Saklanan Veriler:** Bot sohbet mesaj içeriklerini ve üretilen görselleri veritabanında veya diskte **ASLA saklamaz**. Yalnızca alt başlık üstverisi (`threadId`, `ownerId`, zaman damgaları, mesaj sayısı), ilk kullanım onayı (`version`, `at`), kötüye kullanım sayacı ve geçici/kalıcı Piyade AI yasağı (`bans`) ile kimliksiz günlük sayaçlar (`dailyCounters`) saklanır.
- **Silme:** **"Sohbeti Bitir"** düğmesiyle alt başlığınızı istediğiniz an silebilirsiniz; ayrıca 24 saat hareketsizlikte arşivlenir ve **7 gün hareketsizlik sonunda bot tarafından otomatik olarak silinir**.
- **Güvenlik ve Sorumluluk Notları:** Piyade AI **13 yaş ve üzeri** içindir (13–17 yaş için veli/vasi izni gerekir); ilk kullanımda açık onay alınır. Kendine zarar veya kriz ifadelerinde destekleyici yanıt ve yardım kaynaklarına yönlendirme verilir. **Yapay zeka hata yapabilir; yanıtlar tıbbi/sağlık, hukuki veya finansal tavsiye değildir.** Sohbette şifre, kimlik/kart bilgisi, adres veya gizli anahtar **paylaşmayın**.

## 7. Saklama Süreleri ve İmha İlkeleri

| Veri Türü | Saklama Süresi | İmha / Silme Yöntemi |
| --- | --- | --- |
| Oturum dosyası (`piyade.sid` / `sessions.json`) | 24 saat | Süre dolumunda veya çıkışta otomatik silinir |
| Hatırlama belirteci (`pw_remember` / `remember-tokens.json`) | 90 gün (kullanımda yenilenir) | Çıkışta, Profil → Oturumlarım iptalinde, çalınma tespitinde veya hesap silmede derhal silinir |
| Google doğrudan site üyesi kaydı (`members/members.json`) ve geçici teslimat kuyruğu (`members/outbox.jsonl`) | Üye kaydı üyelik süresince; teslimat kuyruğu en fazla **24 saat** | Teslimat kuyruğu iletilince silinir; Profil veya Başvuru Durumu → **Hesabımı Sil** ile üye kaydı, sohbet profili, kendi mesajları/korunmayan dosyaları ve Roblox eşleşmesi derhal silinir (geriye yalnızca kimliksiz `account_deleted` satırı kalır) |
| Bot tarafındaki Google site başvurusu kayıtları (`database.json`) | Bekleyen başvurular en fazla **30 gün** (süresi dolar); karara bağlanan kayıtlar **karardan 30 gün sonra** silinir | Saatlik bakım göreviyle otomatik kalıcı silme (geri çekme, ret veya süre dolumunda Roblox eşleşmesi bırakılır) |
| Discord bot kayıtları, Roblox eşleşmesi ve dil tercihi (`database.json`) | Üyelik süresince (form tekrar-dene taslağı RAM’de **10 dk**, Roblox avatar önbelleği RAM’de **6 saat**) | `/dil-sifirla`, `/kayit-sifirla`, `/veri-sifirla` veya KVKK silme başvurusu ile silinir |
| Küfür/argo algılayıcı metinleri ve sayaçları | Mesaj metni bot veritabanında **saklanmaz** (RAM YZ önbelleği en çok 500 kayıt); `profanityStats` sayacı üyelik/sunucu kayıt süresince | Discord küfür log kanalındaki kayıtlar Discord yönetimi ve saklama kurallarına tabidir; KVKK talebiyle değerlendirilir |
| Aylık oyun ve ses kanalı süresi (Bot: `activityStats`, `activityVoice`) | Yalnızca **bulunulan takvim ayı** (karar izi RAM’de **30 dk**, mobil `/oyun` rolleri **TSİ 00:00**’a dek) | Her ayın 1’inde (TSİ) otomatik sıfırlama; `/aktivitem` ile takip kapatılınca veya sunucudan ayrılınca derhal kalıcı silme |
| Günlük Özel Odalar (Bot: `privateRooms`) | En fazla 1 gün (**TSİ 03:00**’e dek); istekler **15 dk**, lobi mesajı **10 dk** | Her gün TSİ 03:00’te (veya oda sahibi ayrılınca derhal) otomatik silme |
| Discord bot uyarı kayıtları, kanıtları ve yönetim logları (`warnings`, `WARNING_LOG`, `REGISTRATION_EDIT_LOG`) | Puan/roller **30 gün** yeni uyarı alınmazsa otomatik sıfırlanır (`@Askıda` **7 gün**); geçmiş sicil/log kayıtları silme veya `/veri-sifirla` işlemine dek | 30 günlük otomatik af, `/uyari-iptal`, `/veri-sifirla` veya KVKK başvurusu ile inceleme/silme |
| Piyade AI sohbet içeriği ve üretilen görseller | Bot tarafından **saklanmaz (0 gün)** | Üretilen görsel bellekten hemen atılır; Discord gizli alt başlığı **"Sohbeti Bitir"** ile anında veya **7 gün** hareketsizlikte otomatik silinir |
| Piyade AI üstveri, onay, yasak ve kimliksiz günlük sayaçlar | Alt başlık üstverisi silinene dek (en çok 7 gün hareketsiz); günlük sayaçlar **TSİ 00:00**’da sıfırlanır; onay/kötüye kullanım kayıtları güvenlik ve rıza ispatı süresince | Alt başlık silinince üstveri otomatik kalkar; geçici yasak süresi (60 dk) bitince aktif kısıt kalkar; onay/kayıt için KVKK başvurusu yapılabilir |
| Site sohbet mesajları ve ek dosyalar | En fazla **30 gün** | Her gün TSİ 03:00’te otomatik kalıcı silme |
| Kapanan site moderasyon vaka anlık görüntüsü ve kanıtı | Kapanıştan sonra en geç **7 gün** (açık vakalar en çok **90 gün**) | Otomatik kalıcı silme (hesap silme halinde dahi vaka süresi dolana kadar korunur) |
| Site sohbet yaptırım kayıtları ve içeriksiz denetim kaydı | **1 yıl** | Süre dolumunda otomatik temizleme |
| Site (Google) üyesi uyarı kayıtları ve içeriksiz denetim kaydı (`warnings/`) | Kayıt süresi dolduktan / 30 günlük af veya iptal sonrası **12 ay** (365 gün) | Günlük otomatik bakım göreviyle kalıcı silme; hesap silinince kişisel bağlantılar derhal kaldırılır, yalnızca kimlik içermeyen denetim satırı kalır |
| Site (Google) üyesi uyarı kanıt görselleri (`warnings/evidence/`) | En fazla **6 ay** (180 gün) | Günlük otomatik bakım göreviyle diskten kalıcı silme (hesap silinince derhal silinir; üyelere gösterilmez) |
| KVKK başvuru kayıtları ve denetim kaydı | **{{KVKK_RETENTION_DAYS}} gün** (~{{KVKK_RETENTION_YEARS}} yıl) | Yapılandırma süresinin dolumunda güvenli silme |
| İhlal/DMCA bildirim kayıtları ve kanıt görselleri | **{{REPORT_RETENTION_DAYS}} gün** | Yapılandırma süresinin dolumunda güvenli silme |
| Anılarımız fotoğraf/video medyaları (`gallery/files/`) ve içeriksiz denetim kaydı (`gallery/audit.jsonl`) | Medyalar yönetim kaldırana dek; denetim kaydı **1 yıl** | Yönetim sildiğinde veya KVKK kaldırma talebi onaylandığında diskten derhal kalıcı silme |
| Davet sayfası anonim kaynak sayaçları (`invite-stats.json` — kişisel veri yok) | En fazla **400 gün** (hız sınırı RAM’de **1 dk**) | 400 günü aşan gün kayıtları otomatik kırpılır; RAM hız sınırı her dakika temizlenir |
| Pi_COİN sanal ekonomi defteri, günlük PnL, varlık eğrisi ve site kural onayı (Bot + `economy-ui/terms-acceptance.json`) | İşlem defteri **12 ay**, günlük kâr/zarar özetleri **400 gün**, varlık eğrisi (equity) **90 gün**, web kural onayı üyelik süresince | Süresi dolan kayıtlar otomatik temizlenir; Google hesabı silindiğinde bot tarafındaki ekonomi hesabı anonimleştirilir (`deleted`) ve site kural onay kaydı derhal silinir |

## 8. Çocukların ve Reşit Olmayanların Gizliliği

- **13 yaşından küçük bireyler** bu web sitesini, Discord topluluk botunu ve **Piyade AI**’ı **kullanamaz**; 13 yaş altı kullanıcılara ait veri tespit edildiğinde kayıt derhal silinir.
- **13–17 yaş aralığındaki** kullanıcılar, siteye/Discord topluluğuna kayıt olurken ve Piyade AI dahil hizmetleri kullanırken **veli veya yasal vasisinin açık iznine sahip olduklarını** beyan etmiş sayılırlar.
- Veli veya vasiler, reşit olmayan kullanıcıya ait verilerin incelenmesi veya silinmesi için [KVKK Başvuru Formu](/yasal/kvkk-basvuru) veya `{{LEGAL_EMAIL}}` adresi üzerinden her zaman başvuruda bulunabilirler.

## 9. KVKK Madde 11 Kapsamındaki Haklarınız ve Başvuru Yöntemi

KVKK’nın 11. maddesi uyarınca veri sorumlusuna başvurarak şu haklarınızı kullanabilirsiniz:

1. Kişisel verilerinizin işlenip işlenmediğini öğrenme ve işlenmişse buna ilişkin bilgi talep etme,
2. İşlenme amacını ve bunların amacına uygun kullanılıp kullanılmadığını öğrenme,
3. Yurt içinde veya yurt dışında kişisel verilerin aktarıldığı üçüncü kişileri bilme,
4. Kişisel verilerin eksik veya yanlış işlenmiş olması halinde bunların düzeltilmesini isteme,
5. KVKK m.7 şartları çerçevesinde kişisel verilerin silinmesini veya yok edilmesini isteme,
6. Düzeltme, silme veya yok etme işlemlerinin aktarılan üçüncü kişilere bildirilmesini isteme,
7. İşlenen verilerin münhasıran otomatik sistemler vasıtasıyla analiz edilmesi suretiyle aleyhinize bir sonucun ortaya çıkmasına itiraz etme,
8. Kişisel verilerin kanuna aykırı olarak işlenmesi sebebiyle zarara uğramanız halinde zararın giderilmesini talep etme.

**Başvuru Kanalları:**
- Çevrimiçi form: [KVKK Başvuru Formu](/yasal/kvkk-basvuru) (takip kodu üretilir ve durum [sorgulama ekranından](/yasal/kvkk-basvuru/sorgula) izlenebilir),
- E-posta / KEP: `{{LEGAL_EMAIL}}` (varsa KEP: `{{LEGAL_KEP}}`),
- Yazılı başvuru adresi: `{{LEGAL_ADDRESS}}`.

Başvurularınız, talebin niteliğine göre en kısa sürede ve **en geç {{KVKK_RESPONSE_DEADLINE_DAYS}} gün içinde** ücretsiz olarak yanıtlanır. Kimliğinizi doğrulamak amacıyla ek bilgi talep edilebilir.
