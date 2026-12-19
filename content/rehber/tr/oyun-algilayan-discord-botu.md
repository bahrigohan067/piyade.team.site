---
title: Oyun Algılayan Discord Botu Nasıl Çalışır?
description: Piyade World Discord botunun oynadığınız oyunu nasıl algıladığı, aktiflik rolü, otomatik ses aktarımı ve gizlilik/kapatma seçeneklerinin sade açıklaması.
date: 2026-12-19
updated: 2026-12-19
---

*Son güncelleme: 2026-12-19*

Büyük oyun sunucularında arkadaşınızın o an hangi oyunda olduğunu anlamak veya herkesin doğru ses kanalında toplanmasını sağlamak bazen zaman alır. Piyade World (Piyade Dünyası) Discord botu, bunu kolaylaştırmak için oyun etkinliğini algılayan isteğe bağlı bir sistem kullanır. Bu yazıda sistemin tam olarak ne yaptığını, **ne yapmadığını** ve isterseniz nasıl kapatabileceğinizi sade bir dille anlatıyoruz.

## Bot Hangi Bilgiyi Okur? (Ve Neyi Okumaz?)

En sık merak edilen konu gizliliktir: *"Bot bilgisayarımı mı tarıyor?"* **Hayır.**

- Bot yalnızca **Discord'un kendi "Etkinlik Durumu" (`Presence Intent`)** üzerinden paylaştığınız canlı `Playing` (Oynuyor) bilgisini okur.
- Bilgisayarınızda hiçbir program çalıştırılmaz, dosya taranmaz, Roblox veya Steam oturumunuza erişilmez ve ekranınız görülmez.
- `VS Code`, `OBS`, `Roblox Studio` gibi oyun dışı uygulamalar yoksayılır.
- Discord ayarlarınızda "Etkinlik Gizliliği"ni kapalı tutuyorsanız bot zaten hiçbir oyun bilginizi göremez.

## Adım Adım Nasıl Çalışır?

Discord durumunuzda desteklenen bir oyun göründüğünde sistem üç sade adımda ilerler:

### 1. Kısa Onay Süresi ve Aktiflik Rolü

Yanlışlıkla açıp hemen kapattığınız bir oyun için rolünüzün değişmemesi amacıyla bot oyunun kesintisiz **15 saniye** sürmesini bekler (anlık kopmalar için **5 saniye** tolerans tanır). Süre dolduğunda, ilgili oyun ailesinin geçici **aktiflik rolü** hesabınıza verilir. Böylece ses kanalındaki ve sunucudaki diğer üyeler o an o oyunu oynadığınızı kolayca görebilir.

### 2. İptal Edilebilir Otomatik Ses Aktarımı

Eğer oyun açtığınızda bir ses kanalındaysanız, bot sizi doğrudan sürüklemez. Önce kısa bir bekleme (3 saniye) ardından bot komut kanalında **10 saniyelik iptal edilebilir bir geri sayım** gösterir. İptal etmezseniz sizi onaylanan oyunun ses kanalına taşır. Bağlantı kopması gibi durumlarda oturum başına en fazla 3 kez yeniden dener.

Oyun bittiğinde ise yönetilen oyun ses kanalından sessizce genel salona (**Salon 1**) geri taşınırsınız. Bu sayede oyun bitiminde kanal değiştirmeyi unutsanız bile düzen korunur.

### 3. Aylık Oyun ve Ses Süreleri

Bot, kalıcı olarak yalnızca **bulunulan takvim ayı** için oyun bazlı toplam saniyeyi ve ses kanalı toplam saniyesini (AFK kanalı ve özel oda lobisi hariç) 60 saniyelik aralıklarla biriktirir. Hangi gün saat kaçta oynadığınıza dair kişisel bir zaman çizelgesi veya geçmiş tutulmaz.

Her ayın **1'inde (TSİ)** kişisel aylık süreleriniz tamamen sıfırlanır. Sıfırlama öncesinde yalnızca takibi açık üyelerin aylık oyun toplamları, kullanıcı kimliği **olmadan** sunucunun anonim "Tüm Zamanlar" toplamına eklenir. Anasayfadaki "Sunucuda En Çok Oynanan Oyunlar" tablosu da bu anonim toplamlardan oluşur.

### Manuel / Mobil Kullanım

Telefondan bağlanıyorsanız veya Discord'da oyun durumunuz görünmüyorsa `/oyun` komutuyla manuel olarak oyun aktiflik rolü seçebilirsiniz. Manuel seçilen bu roller süre tutmaz, otomatik ses aktarması yapmaz ve her gece **TSİ 00:00**'da otomatik temizlenir.

## Bot Sesinizi Dinler mi?

**Hayır.** Botun sunucuda sabit ses kanalı bağlantısı olsa bile kendisini tamamen sessiz ve sağır (`selfMute`, `selfDeaf`) durumda tutar. Hiçbir üyenin sesini dinlemez, kaydetmez veya analiz etmez.

## Gizlilik ve Kapatma Seçenekleri

Bu özelliklerin hiçbiri zorunlu değildir; kontrol tamamen sizdedir:

- **Taşınmayı tek seferlik durdurmak için:** Bot komut kanalında çıkan 10 saniyelik geri sayımı iptal edebilirsiniz (sunucu genelindeki otomatik aktarma anahtarı Developer rolü tarafından `/ses-aktarma` ile açılıp kapatılır).
- **Oyun ve ses takibini tamamen kapatmak için:** `/aktivitem` üzerinden takibi kapatabilirsiniz. Kapattığınız anda **o aya ait tüm oyun ve ses süreleriniz, bellek durumunuz ve aktiflik rolleriniz derhal silinir.**
- **Sunucudan ayrılırsanız:** Tüm kişisel etkinlik verileriniz otomatik olarak silinir.
- **Daha fazla ayrıntı:** Tüm teknik saklama sürelerini [Gizlilik Politikası](/yasal/gizlilik-politikasi) sayfasından okuyabilirsiniz.

**Yaş ve güvenlik notu:** Piyade World ve bağlı Discord botu yalnızca **13 yaş ve üzeri** kullanıcılar içindir (13–17 yaş için veli/vasi izni gerekir). Bot komutları dışında hiçbir üçüncü taraf "durum takip" bağlantısına veya eklentisine hesabınızı bağlamayın.

## Sıkça Sorulan Sorular

### Oyun takibini kapatırsam sunucudaki normal kayıtlı rollerimi kaybeder miyim?

Hayır. Takibi kapattığınızda yalnızca geçici aktiflik rolleriniz ve o aya ait kişisel süreleriniz silinir; kayıtlı üye ve sabit oyun rolleriniz etkilenmez.

### Oyunu açtığımda hemen başka odaya taşınmak istemiyorum, ne yapabilirim?

Taşınmadan önce çıkan 10 saniyelik geri sayımı tek seferlik iptal edebilir veya `/aktivitem` üzerinden kişisel takibi/aktarım tercihinizi kapatabilirsiniz.

### Anasayfadaki "En Çok Oynanan Oyunlar" listesinde benim adım görünür mü?

Hayır. Anasayfadaki liste yalnızca sunucu genelindeki anonim toplam süreleri ve oyuncu sayılarını gösterir; hiçbir üyenin adı veya kimliği yayınlanmaz.

<!-- doğrulanacak: Salon 1 dışındaki ses lobilerinden otomatik taşıma yapılıp yapılmadığı ve `/aktivitem` içinde ayrı bir kişisel aktarım kapatma düğmesi olup olmadığı. -->
