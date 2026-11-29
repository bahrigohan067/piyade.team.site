/**
 * Alt Bilgi Sosyal Medya & Mağaza Bağlantıları Tek Kaynağı
 *
 * - Görünür metinler ve erişilebilirlik etiketleri locales/tr.json ve locales/en.json içinde tutulur.
 * - JSON-LD Organization.sameAs listesine yalnızca sosyal medya hesapları (Instagram, YouTube) eklenir;
 *   mağaza bağlantısı sameAs içine dahil edilmez.
 */

const SOCIAL_LINKS = Object.freeze([
  Object.freeze({
    id: 'instagram',
    url: 'https://www.instagram.com/piyadeworld/',
    handle: '@piyadeworld',
    includeInSameAs: true,
  }),
  Object.freeze({
    id: 'youtube',
    url: 'https://www.youtube.com/channel/UC-EPl_1ZtyhpGoseS404sPw',
    includeInSameAs: true,
  }),
  Object.freeze({
    id: 'shop',
    url: 'https://www.shopier.com/piyade_world',
    includeInSameAs: false,
  }),
]);

/**
 * JSON-LD Organization.sameAs alanı için doğrulanmış sosyal medya adreslerini döndürür.
 * @returns {string[]}
 */
function getSameAsUrls() {
  return SOCIAL_LINKS.filter((item) => item.includeInSameAs === true && typeof item.url === 'string')
    .map((item) => item.url.trim())
    .filter((u) => /^https?:\/\/\S+/i.test(u));
}

module.exports = {
  SOCIAL_LINKS,
  getSameAsUrls,
};
