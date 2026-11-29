/**
 * Onay Butonu Parlama ve Cam Kırığı (Aero Shards) Efekti Yapılandırması
 *
 * - Görsel renklerin tamamı public/css/theme.css içindeki --fx-* değişkenlerinden okunur.
 * - Efekt hiçbir zaman buton işlemini veya form gönderimini geciktirmez / engellemez.
 */
const UI_FX_CONFIG = Object.freeze({
  shardCount: 12,
  lowPowerShardCount: 6,
  duration: 650,
  maxConcurrent: 3,
  glow: true,
  enableSound: true,
});

module.exports = UI_FX_CONFIG;
