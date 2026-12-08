---
title: Pi_COİN Ekonomi, Kurgusal Borsa ve Şans Oyunları Kuralları
version: 1.1
lastUpdated: 2026-12-08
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

## 6. Sorumlu Oyun, Yaş Uygunluğu ve Sıralama Gizliliği

- **Yalnızca Eğlence Amaçlıdır:** Pi_COİN ve bağlı tüm borsa/oyun modülleri yalnızca topluluk içi eğlence içindir; hiçbir gerçek para, ödül, ticari kazanç veya finansal getiri vadetmez.
- **Yaş Uygunluğu:** Platform **13 yaş ve üzeri** üyeler içindir; **13–17 yaş** arasındaki üyelerin veli/vasi izniyle katılımı gerekir. Şans oyunları yetişkinlere yönelik mekanikler içerebileceğinden, topluluk yönetimi oyun erişimini belirli bir sunucu rolüne (`ECONOMY_GAMES_REQUIRE_ROLE_ID`) bağlayabilir. Yeni üyeler ilk 24 saat boyunca havale/transfer yapamaz ve oyun başına en çok `100 Pi` bahis oynayabilir.
- **Günlük Kayıp Limiti:** Varsayılan günlük net kayıp limiti `10.000 Pi`’dir ve cüzdandaki bakiyenizin en fazla `%25`’i tek turda bahis yapılabilir. Limiti düşürmek **anında** geçerli olur; limiti artırma talepleri sorumlu oyun gereği **24 saat bekleme süresi** sonunda yürürlüğe girer.
- **Geri Alınamaz Mola ve 3 Tur Hatırlatması:** Aynı oyunda arka arkaya 3 tur oynandığında kısa mola hatırlatması gösterilir. İstediğiniz an `1 saat`, `24 saat`, `7 gün` veya `30 gün` şans oyunları molası başlatabilirsiniz. Başlatılan mola **geri alınamaz ve kısaltılamaz** (borsa ve banka cüzdanı kullanıma açık kalır).
- **Sıralama ve Gizlilik:** Sıralama yalnızca **Net Servet** üzerinden yapılır; **kumar kazancı sıralaması yoktur**. Yönetim (yetkili/Developer) hesapları ünvan ve ödül dışıdır. Cüzdan → Hesap Ayarları bölümünden "Sıralamada gizle" seçeneğini açtığınızda adınız anında `Anonim #N` olarak gizlenir.

Veri işleme ve saklama ayrıntıları için [Gizlilik Politikası](/yasal/gizlilik-politikasi) ve [KVKK Aydınlatma Metni](/yasal/kvkk-aydinlatma) sayfalarını inceleyebilirsiniz.
