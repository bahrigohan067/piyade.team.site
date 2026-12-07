/**
 * ==============================================================================
 * ✅ PIYADE WORLD — AYRILMIŞ (BİRLEŞİK OLMAYAN) AÇIK RIZA MADDELERİ KATALOĞU
 * ==============================================================================
 * Her açık rıza maddesi bağımsız kimlik (id) ve sürüm (version) taşır.
 * Hiçbir madde birbirine bağlanmaz ("hepsini tek seferde kabul et" yaklaşımı YOK).
 * ==============================================================================
 */

const EXPLICIT_CONSENTS = Object.freeze([
  {
    id: 'chat_moderation_review',
    version: '1.0',
    upcoming: false,
    scope: 'site',
    tr: {
      code: 'Madde A',
      title: 'Sohbet İçeriklerinin Rapor veya Otomatik Filtre Halinde Moderatörlerce İncelenmesi',
      summary:
        'Birebir sohbetler rutin olarak izlenmez; yalnızca taraflardan biri bir mesajı raporladığında veya yerel otomatik metin filtresi yüksek riskli bir örüntü işaretlediğinde, ilgili vaka penceresinin kopyası yetkili Community Official moderatörlerince incelenebilir.',
      impact:
        'Bu rızayı vermemeniz sitenin genel sayfalarını, kuralları veya topluluk kaydını kullanmanızı engellemez; yalnızca isteğe bağlı birebir Sohbet bölümünün kullanımı bu inceleme mekanizmasına tabidir.',
    },
    en: {
      code: 'Item A',
      title: 'Moderator Review of Chat Content Upon User Report or Auto-Flag',
      summary:
        'Private one-to-one chats are never routinely monitored. Only when a participant reports a message or the local text-only auto-filter flags a high-risk pattern may a copied snapshot of the relevant case window be reviewed by authorized Community Official moderators.',
      impact:
        'Declining this consent does not affect your access to public site pages, rules, or community registration; it applies solely to the optional private Chat feature.',
    },
  },
  {
    id: 'chat_profile_game_usernames',
    version: '1.1',
    upcoming: false,
    scope: 'site',
    tr: {
      code: 'Madde B',
      title: 'Oyun Kullanıcı Adlarınızın Sohbet Profilinde Diğer Kayıtlı Üyelere Gösterilmesi',
      summary:
        'Üyelik sırasında paylaştığınız oyun kullanıcı adlarının (Roblox, CS2, Zula, Minecraft) sohbet profil kartınızda diğer kayıtlı topluluk üyelerine görünür kılınması.',
      impact:
        'Tamamen isteğe bağlıdır; rızanızı geri çektiğinizde veya Profil → Gizlilik anahtarını kapattığınızda oyun kullanıcı adlarınız sohbet profilinizde derhal gizlenir.',
    },
    en: {
      code: 'Item B',
      title: 'Displaying Your Game Usernames on Your Chat Profile to Other Registered Members',
      summary:
        'Making the game usernames you registered (Roblox, CS2, Zula, Minecraft) visible on your chat profile card to other registered community members.',
      impact:
        'Strictly optional; withdrawing this consent or toggling off the Profile → Privacy switch immediately hides your game usernames on your chat profile.',
    },
  },
  {
    id: 'international_data_transfer',
    version: '1.2',
    upcoming: false,
    scope: 'site',
    tr: {
      code: 'Madde C',
      title: 'Verilerin Yurt Dışındaki Barındırma, Kimlik ve Yapay Zeka Sağlayıcılarına Aktarılması',
      summary:
        'Web sitesi, bağlı Discord botu ve kimlik doğrulama akışlarının çalışabilmesi için zorunlu teknik verilerin yurt dışında sunucuları bulunabilen bulut barındırma sağlayıcısı (Railway) ile üçüncü taraf platform API’lerine (Discord, Google OAuth, Google Fonts, Roblox herkese açık sorguları ve ilgili Discord bot özellikleri için Google Gemini yapay zeka hizmeti) aktarılması.',
      impact:
        'Site hesabı oluşturmak ve kullanmak için gereklidir; bu rızayı geri çektiğinizde hesap ve sohbet kullanımı sona erer ve Hesabımı Sil işlemi önerilir. Yurt dışı aktarım hukuki dayanağı (KVKK m.9) hukuki inceleme ile kesinleştirilmelidir.',
    },
    en: {
      code: 'Item C',
      title: 'Transfer of Data to International Hosting, Identity, and AI Providers',
      summary:
        'Transferring strictly necessary technical and account data to cloud hosting infrastructure (Railway) and third-party APIs (Discord, Google OAuth, Google Fonts, public Roblox lookups, and Google Gemini AI service for applicable Discord bot features) whose servers may be located abroad.',
      impact:
        'Required to create and operate a site account; withdrawing this consent ends account and chat access and we recommend using Delete Account. The final KVKK Article 9 transfer mechanism is subject to legal counsel review.',
    },
  },
  {
    id: 'piyade_ai_google_gemini',
    version: '1.0',
    upcoming: false,
    scope: 'discord',
    tr: {
      code: 'Madde D',
      title: 'Piyade AI Sohbetinde Yazdıklarımın Google’ın Yapay Zeka Hizmetine Gönderilmesi',
      summary:
        'Discord’daki kişiye özel Piyade AI gizli alt başlığında yazdığınız mesajların (en fazla 2.000 karakter ve konuşma bağlamı olarak son 24 mesaj) ile yetkili tarafından açılması halinde görsel üretim istemlerinin yanıt üretilebilmesi için Google’ın yapay zeka hizmetine (Google Gemini API) gönderilmesi. Bot sohbet içeriklerini ve üretilen görselleri kendi veritabanında saklamaz.',
      impact:
        'Tamamen isteğe bağlıdır; bu rızayı vermemeniz sitenin veya Discord sunucusunun diğer hiçbir özelliğini etkilemez. Onay Discord’da Piyade AI ilk kullanımında alınır; "Sohbeti Bitir" düğmesiyle sohbet alt başlığınızı istediğiniz an silebilir veya KVKK Başvuru Formu üzerinden rızanızı geri çekebilirsiniz.',
    },
    en: {
      code: 'Item D',
      title: 'Sending My Piyade AI Chat Messages to Google’s AI Service',
      summary:
        'Transmitting messages you write in your private Piyade AI Discord thread (up to 2,000 characters plus up to the last 24 messages for context) — and image generation prompts if enabled by staff — to Google’s AI service (Google Gemini API) to generate replies. The bot never stores chat contents or generated images in its own database.',
      impact:
        'Strictly optional; declining does not affect any other website or Discord server feature. Consent is collected in Discord on first use of Piyade AI; you can delete your thread anytime via the "End Chat" button or withdraw consent via the KVKK Request Form.',
    },
  },
  {
    id: 'google_application_staff_review',
    version: '1.0',
    upcoming: false,
    scope: 'site',
    tr: {
      code: 'Madde E',
      title: 'Google Başvuru Bilgilerimin Onay İçin Discord Sunucusundaki Yetkililerle Paylaşılması',
      summary:
        'Google ile site üyeliğine başvururken girdiğiniz takma ad, seçilen oyun kullanıcı adları, yaş grubu (13-17 için veli/vasi izni beyanı) ve Roblox hesap doğrulama bilgilerinin yalnızca üyelik onay-red değerlendirmesi amacıyla Discord sunucusundaki yetkili kayıt onay kanalına iletilmesi. Google e-posta adresiniz ve Google profil adınız yetkililere ASLA gösterilmez; karar sonrası kayıt bot tarafında 30 gün içinde otomatik silinir.',
      impact:
        'Google ile yeni site üyeliği başvurusu gönderebilmek için gereklidir; bu rızayı vermeden başvuru oluşturulamaz. Üyeliğiniz onaylandıktan sonra rızayı geri çekmek veya verilerinizi kaldırmak için Profil → Hesabımı Sil ya da KVKK Başvuru Formu kullanılabilir.',
    },
    en: {
      code: 'Item E',
      title: 'Sharing My Google Application Information with Discord Staff for Approval',
      summary:
        'Transmitting the nickname, selected game usernames, age group (and parental consent declaration for ages 13–17), and Roblox verification details you submit during Google site signup to the authorized Discord staff approval channel solely to review and approve or reject your membership. Your Google email address and Google profile name are NEVER shown to staff; decided records are automatically deleted by the bot after 30 days.',
      impact:
        'Required to submit a new Google site membership application; applications cannot be submitted without this consent. After approval, you may delete your account or submit a KVKK request at any time.',
    },
  },
  {
    id: 'economy_leaderboard_visibility',
    version: '1.0',
    upcoming: false,
    scope: 'site',
    tr: {
      code: 'Madde F',
      title: 'Pi_COİN Net Servet Sıralamasında Görünen Adımın Listelenmesi',
      summary:
        'Pi_COİN kurgusal borsa ve ekonomi panelinde haftalık veya aylık Net Servet sıralamasında görünen adınızın diğer kayıtlı topluluk üyelerine gösterilmesi. Kumar kazancı sıralaması hiçbir zaman yapılmaz.',
      impact:
        'Tamamen isteğe bağlıdır; Borsa → Cüzdan → Ayarlar bölümünden "Sıralamada gizle" anahtarını açtığınızda adınız derhal "Anonim #N" olarak gizlenir ve ekonomi kullanımınız hiçbir şekilde kısıtlanmaz.',
    },
    en: {
      code: 'Item F',
      title: 'Displaying My Display Name on the Pi_COİN Net Worth Leaderboard',
      summary:
        'Displaying your community display name on the weekly or monthly Pi_COİN Net Worth leaderboard to other registered members. No gambling winnings leaderboard is ever published.',
      impact:
        'Strictly optional; enabling "Hide me on leaderboard" under Market → Wallet → Settings immediately replaces your name with "Anonymous #N" without affecting your economy access.',
    },
  },
]);

function getExplicitConsents(lang = 'tr') {
  const isEn = lang === 'en';
  return EXPLICIT_CONSENTS.map((item) => {
    const loc = isEn ? item.en : item.tr;
    return {
      id: item.id,
      version: item.version,
      upcoming: item.upcoming,
      scope: item.scope || 'site',
      code: loc.code,
      title: loc.title,
      summary: loc.summary,
      impact: loc.impact,
    };
  });
}

function getExplicitConsentById(id) {
  return EXPLICIT_CONSENTS.find((c) => c.id === String(id || '').trim()) || null;
}

module.exports = {
  EXPLICIT_CONSENTS,
  getExplicitConsents,
  getExplicitConsentById,
};
