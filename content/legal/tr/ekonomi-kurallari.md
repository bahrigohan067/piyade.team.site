---
title: Pi_COİN Ekonomi, Kurgusal Borsa ve Şans Oyunları Kuralları
version: 1.2
lastUpdated: 2026-12-09
---

# Pi_COİN Ekonomi, Kurgusal Borsa ve Şans Oyunları Kuralları

Bu belge, **Piyade World (Piyade Dünyası)** web sitesinde (`/borsa`) ve bağlı Discord botunda sunulan **Pi_COİN** sanal ekonomi, kurgusal borsa ve şans oyunları özelliklerinin kurallarını ve sorumlu oyun ilkelerini açıklar.

## 1. Pi_COİN Nedir? (Kapalı Devre Sanal Oyun Birimi)

- **Pi_COİN**, yalnızca Piyade topluluğunun eğlence ve etkileşim amaçlı kapalı devre **sanal oyun birimidir** ("Piyade COİN").
- **Gerçek Değeri Yoktur:** Pi_COİN’in hiçbir gerçek parasal, maddi veya ticari değeri yoktur; gerçek paraya, Robux’a, dijital kupona, eşyaya veya gerçek değer taşıyan herhangi bir varlığa **dönüştürülemez, çekilemez ve satılamaz**.
- **Gerçek Kripto Para Değildir:** Pi_COİN bir kripto para birimi, token, blokzincir varlığı veya yatırım aracı değildir; **"Pi Network"** kripto para projesi veya herhangi bir finansal kuruluşla **hiçbir ilgisi yoktur**.

## 2. Kurgusal Borsa Bildirimi (Yatırım Tavsiyesi Değildir)

- Sitede ve botta yer alan 24 varlık (`PYDH`, `TACM`, `BCNG` ve diğer kurgusal topluluk varlıkları) tamamen **otonom ve kurgusal** bir oyun simülasyonudur.
- Fiyat hareketleri, haber başlıkları, temettü ödemeleri ve Korku-Açgözlülük göstergesi yalnızca oyun içi sanal istatistiklerdir; **gerçek finansal piyasaları yansıtmaz ve hiçbir şekilde yatırım tavsiyesi değildir**.
- Alım/satım işlemlerinde `%0,5` (en az `1 Pi`) sanal işlem ücreti ve yalnızca kârlı satışlarda gerçekleşen kâr üzerinden `%2` sanal vergi uygulanır; aşırı oynaklıkta devre kesici (2 dk işlem durdurma) devreye girebilir.

## 3. Kesin Yasaklar ve Kötüye Kullanım

Aşağıdaki eylemler kesinlikle yasaktır:

1. **Gerçek Değer Karşılığı Alım-Satım:** Pi_COİN’i gerçek para, Robux, oyun hesabı, nitro, hediye kartı veya gerçek değeri olan herhangi bir şey karşılığında satmak, satın almak veya takas etmeye çalışmak.
2. **Çoklu Hesap (Alt Hesap) Kullanımı:** Birden fazla Discord veya Google hesabı açarak günlük ödül, yardım paketi, bedava çark veya piyango bileti toplamak ya da ana hesaba aktarmak.
3. **Hesap Sızdırma ve Anlaşmalı Aktarım:** Transfer, düello veya benzeri mekanizmalarla sistematik bakiye sızdırmak.
4. **Otomasyon ve Hile:** Betik (script), makro, otomatik tıklayıcı veya API istismarı ile haksız avantaj sağlamak.
5. **Hata İstismarı:** Sistemdeki olası bir yazılım hatasını bildirmek yerine bakiye çoğaltmak amacıyla kullanmak.

## 4. Yaptırımlar ve İtiraz Yolu

Kuralların ihlali halinde yetkili yönetim (Developer) denetim kaydı oluşturarak şu tedbirleri uygulayabilir:

- Haksız elde edilen sanal bakiyenin düzeltilmesi veya sıfırlanması,
- Ekonomi hesabının geçici olarak dondurulması veya kalıcı ekonomi yasağı uygulanması,
- Mevcut topluluk disiplin ve uyarı sisteminin işletilmesi.

Bir kararın hatalı olduğunu düşünüyorsanız [İhlal Bildir](/bildir) veya [KVKK Başvuru Formu](/yasal/kvkk-basvuru) üzerinden ya da `{{LEGAL_EMAIL}}` adresinden itirazda bulunabilirsiniz.

## 5. Şans Oyunları, Hedef RTP ve Kanıtlanabilir Adillik

- **9 Oyun ve Hedef Teorik Geri Dönüş (RTP) Oranları:**
  - Yazı-Tura (`%95`), Piyade Slot (`%93`), Blackjack (`%94–96`), Taç Roketi (`%95`), Mayın (`%95`), Taç Çarkı (`%92` + günlük ücretsiz çark), Haftalık Piyango (`%85` ödül havuzu dağıtımı), Düello (`%95`, `%5` kasa ücreti), Piyade Kazı Kazan (`%91`, `25 / 50 / 100 / 250 Pi` sabit bilet tutarları ve Kraliyet Çarpanı).
- **Sunucu Otoritesi ve Kanıtlanabilir Adillik:** Tüm oyun sonuçları sunucuda kriptografik **HMAC-SHA256** yöntemiyle üretilir; tarayıcı sonuç üretmez. Her tamamlanan turun ardından "Kanıt" penceresinden `commitHash`, `serverSeed` ve `nonce` değerleri doğrulanabilir.
- **Taç Roketi Ağ Gecikmesi Notu:** Taç Roketi tamamen sunucu saatine göre işler ve **gecikme telafisi yoktur**; ağ gecikmesinden etkilenmemek için otomatik çekme hedefi kullanmanız önerilir.
- **Platform Bütünlüğü:** Başlatılan bir oyun başladığı platformda (Site veya Discord) devam eder; diğer platformdan dilerseniz otomatik sonlandırılabilir.

## 6. Parası Kadar Bahis, İflas Kuralı, Yaş Uygunluğu ve Sıralama Gizliliği

- **Yalnızca Eğlence Amaçlıdır:** Pi_COİN ve bağlı tüm borsa/oyun modülleri yalnızca topluluk içi eğlence içindir; hiçbir gerçek para, ödül, ticari kazanç veya finansal getiri vadetmez.
- **Yaş Uygunluğu ve Rol Kısıtı:** Platform **13 yaş ve üzeri** üyeler içindir; **13–17 yaş** arasındaki üyelerin veli/vasi izniyle katılımı gerekir. Şans oyunları yetişkinlere yönelik mekanikler içerebileceğinden, topluluk yönetimi oyun erişimini belirli bir sunucu rolüne (`ECONOMY_GAMES_REQUIRE_ROLE_ID`) bağlayabilir. Yeni üyeler ilk 24 saat boyunca üye-üye havale/transfer yapamaz.
- **Parası Kadar Bahis ve İflas Kuralı:** Şans oyunlarında varsayılan mola, zorunlu bekleme süresi veya `%25` bahis kısıtı yoktur; her oyunda cüzdanındaki kullanılabilir bakiyen kadar bahis oynayabilirsin (Kazı Kazan biletleri `25 / 50 / 100 / 250 Pi`, Piyango bileti `100 Pi` sabit tutarlıdır). Cüzdan bakiyen bir oyunun en düşük bahis eşiğinin (genel olarak `10 Pi`, Kazı Kazan için `25 Pi`, Piyango için `100 Pi`) altına düştüğünde **iflas** durumuna geçersin ve ek bakiye edinene kadar yeni ücretli bahis açamazsın.
- **İflastan Kurtulma Yolları:** Bakiyen bittiğinde **Günlük Maaş** (`1.000 Pi` taban + seri bonusu), net servetin `200 Pi` altındaysa 24 saatte bir **Yardım Paketi** (`500 Pi`), günde bir **Ücretsiz Taç Çarkı** (`50–500 Pi`) alabilir veya **Portföyündeki kurgusal hisseleri satarak** yeniden bakiye oluşturabilirsin.
- **İsteğe Bağlı Kendi Günlük Limitin:** Sunucu yapılandırmasında açıksa (`ECONOMY_SELF_LIMIT_ENABLED`), dilersen Oyunlar → **Oyun Ayarlarım** menüsünden (veya Discord'da `/pi limit`) tamamen isteğe bağlı kendi günlük net kayıp limitini belirleyebilir, değiştirebilir veya **anında kaldırabilirsin** (varsayılan olarak kapalıdır ve bekleme süresi yoktur).
- **Ödeme Tavanı ve Düello Hile Koruması:** Sanal para arzını korumak amacıyla tek turda kazanılabilecek en yüksek ödeme tavanı genel oyunlarda `5.000.000 Pi`, Piyade Kazı Kazan biletlerinde `100.000 Pi` ile sınırlıdır. Hesap sızdırma ve anlaşmalı aktarımı önlemek için üye başına günde en fazla `30` düello ve aynı iki hesap arasında günlük en fazla `100.000 Pi` net akış sınırı uygulanır.
- **Sıralama ve Gizlilik:** Sıralama yalnızca **Net Servet** üzerinden yapılır; **kumar kazancı sıralaması yoktur**. Yönetim (yetkili/Developer) hesapları ünvan ve ödül dışıdır. Cüzdan → Hesap Ayarları bölümünden "Sıralamada gizle" seçeneğini açtığınızda adınız anında `Anonim #N` olarak gizlenir.

Veri işleme ve saklama ayrıntıları için [Gizlilik Politikası](/yasal/gizlilik-politikasi) ve [KVKK Aydınlatma Metni](/yasal/kvkk-aydinlatma) sayfalarını inceleyebilirsiniz.
