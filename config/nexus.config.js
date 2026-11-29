/**
 * Nexus UI Tarzı Bağımsız Bileşen Parametreleri (Floating Dock, Orbital Loader).
 * Tüm görsel renkler public/css/theme.css içindeki mor tema değişkenlerinden okunur.
 */
const NEXUS_CONFIG = {
  floatingDock: {
    distance: 112,
    magnification: 1.45,
    neighborShiftPx: 9,
    expandedIconScale: 1.24,
    expandedRowShiftPx: 6,
    spring: {
      stiffness: 340,
      damping: 24,
      mass: 0.85,
    },
    mobileStaggerMs: 42,
  },
  orbitalLoader: {
    enableSound: false,
    requestTimeoutMs: 45000,
    successRedirectDelayMs: 750,
  },
};

module.exports = NEXUS_CONFIG;
