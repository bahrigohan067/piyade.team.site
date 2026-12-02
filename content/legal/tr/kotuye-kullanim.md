---
title: Kötüye Kullanım ve İhlal Bildirim Prosedürü
version: 1.1
lastUpdated: 2026-12-02
---

# Kötüye Kullanım ve İhlal Bildirim Prosedürü

**Piyade World (Piyade Dünyası)** topluluğunu herkes için güvenli, saygılı ve hukuka uygun tutmak amacıyla şeffaf bir bildirim ve inceleme süreci uygulanır.

## 1. Hangi Durumlar Bildirilebilir?

[İhlal Bildir](/bildir) sayfası üzerinden (üyelik veya giriş zorunluluğu olmadan) şu 10 kategoride bildirim gönderebilirsiniz:

| Kategori | İnceleyen Ekip | Öncelik / Hedef İlk İnceleme |
| --- | --- | --- |
| 🆘 Çocuk Güvenliği | Community Official (Moderasyon) | **Kritik** — En kısa sürede (öncelikli, hedef < 4 saat) |
| ⚠️ Tehdit / Şiddet | Community Official (Moderasyon) | **Yüksek** — Hedef < 12 saat |
| 🔞 Cinsel / Uygunsuz İçerik | Community Official (Moderasyon) | **Yüksek** — Hedef < 24 saat |
| 🚨 Taciz / Zorbalık | Community Official (Moderasyon) | **Normal** — Hedef 24–48 saat |
| 🎭 Dolandırıcılık / Spam | Community Official (Moderasyon) | **Normal** — Hedef 24–48 saat |
| 🪪 Hesap / Kimlik Taklidi | Community Official (Moderasyon) | **Normal** — Hedef 24–48 saat |
| ⚖️ Yasa Dışı İçerik | Yönetim (Developer & Yönetmenlik) | **Yüksek** — Hedef < 24 saat |
| 🔐 Kişisel Veri / Gizlilik İhlali (KVKK) | Yönetim (Developer & Yönetmenlik) | **Yüksek** — Hedef < 24 saat |
| ©️ Telif Hakkı / Fikri Mülkiyet (DMCA) | Yönetim (Developer & Yönetmenlik) | **Normal** — Hedef 24–72 saat |
| 📌 Diğer Site / Güvenlik Bildirimleri | Yönetim (Developer & Yönetmenlik) | **Düşük / Normal** — Hedef 48–72 saat |

> **Sohbet ve Discord / Piyade AI Bildirimleri:** Birebir site sohbetinde belirli bir mesajı bildirmek için doğrudan o mesajın üzerindeki **"Raporla"** düğmesini kullanmanız önerilir; böylece mesaj çevresi (30 mesajlık anlık görüntü) güvenli biçimde kopyalanır. Discord sunucusundaki, günlük özel odalardaki veya **Piyade AI** sohbetlerindeki güvenlik/kötüye kullanım durumları da [İhlal Bildir](/bildir) sayfasında olay yeri **Discord** seçilerek bildirilebilir.

## 2. Bildirim Nasıl Gönderilir ve Takip Edilir?

1. [İhlal Bildir](/bildir) sayfasındaki kategori tuş takımından ilgili başlığı seçin.
2. Olay yerini (*Site, Sohbet, Discord, Diğer*), varsa bağlantı/kimliği ve en fazla 2000 karakterlik açıklamanızı yazın.
3. İsteğe bağlı olarak en fazla **3 adet ekran görüntüsü/kanıt** (`PNG`, `JPG`, `WEBP`, her biri en çok **5 MB**) ekleyin. Kanıtlar herkese açık yayınlanmaz, erişim kontrollü alanda saklanır ve yetkili panelde varsayılan olarak bulanık gösterilir.
4. Gönderim sonrası üretilen **`RPT-YYYY-XXXXX`** takip kodunu saklayın ve [Durum Sorgulama](/bildir/sorgula) ekranından başvurunuzun durumunu (*Yeni, İnceleniyor, İşlem Yapıldı, Dayanak Yok, Kapandı*) takip edin.

## 3. Tarafsızlık, Çıkar Çatışması ve Denetim

- Kendisi bildirimde adı geçen veya bildirimi gönderen yetkili ilgili kaydı açamaz (**çıkar çatışması engeli**).
- Yetkili rolleri her istekte Bot API’den önbelleksiz **taze** doğrulanır.
- Her görüntüleme ve durum değişikliği **içerik kopyalanmadan** denetim kaydına yazılır.
- Bildirim kayıtları ve kanıt dosyaları en fazla **{{REPORT_RETENTION_DAYS}} gün** saklanır.

## 4. Olası Sonuçlar ve Otomatik Korumalar

İnceleme sonucunda duruma göre şu adımlar uygulanabilir: içeriğin kaldırılması, sözlü veya resmi disiplin uyarısı ([Genel Kurallar](/kurallar)), sohbet susturma/yasaklama, Piyade AI erişiminin geçici veya kalıcı olarak kısıtlanması (tekrarlı kötüye kullanımda örneğin 24 saatte 5 ihlalde 60 dakika otomatik geçici yasak uygulanır), topluluk erişiminin sonlandırılması veya kanunen zorunlu hallerde yetkili makamlara bildirim. Dayanak bulunmayan bildirimler gerekçe notuyla kapatılır.

## 5. Yanlış / Kötü Niyetli Bildirim Uyarısı ve İtiraz

- Sistemi meşgul etmek, başka bir üyeyi haksız yere hedef almak veya sahte kanıt sunmak amacıyla yapılan kötü niyetli bildirimler disiplin işlemine yol açabilir.
- Hakkınızda uygulanan bir işleme veya reddedilen bildiriminize itiraz etmek için takip kodunuzla birlikte `{{LEGAL_EMAIL}}` adresine yazabilir veya Discord sunucumuzdaki üst yönetimle iletişime geçebilirsiniz.
