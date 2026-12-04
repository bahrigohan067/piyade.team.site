#!/usr/bin/env node
/**
 * Grandfather Geçiş Betiği (Google Site Üyeleri)
 *
 * Bu sürümden önce oluşturulmuş (approvedVia alanı olmayan) tüm aktif Google üyelerini
 * kalıcı olarak approvedVia='legacy' olarak işaretler; yeniden onay İSTENMEZ.
 *
 * Kullanım:
 *   node scripts/migrate-google-members.js            -> İleri geçiş (idempotent)
 *   node scripts/migrate-google-members.js --rollback -> Yedek anlık görüntüden geri al
 */

const { getMemberStore } = require('../services/memberStore');

function main() {
  const args = process.argv.slice(2);
  const isRollback = args.includes('--rollback');
  const store = getMemberStore();

  if (isRollback) {
    const res = store.rollbackLegacyMigration();
    if (!res.ok) {
      console.error(`[GEÇİŞ GERİ ALMA] Başarısız: ${res.code}`);
      process.exit(1);
    }
    console.log(`[GEÇİŞ GERİ ALMA] Başarılı: ${res.restoredCount} üye kaydı önceki haline döndürüldü.`);
    return;
  }

  const res = store.migrateLegacyActiveMembers();
  if (res.alreadyUpToDate) {
    console.log('[GEÇİŞ] Güncellenecek eski aktif üye yok (zaten güncel).');
  } else {
    console.log(`[GEÇİŞ] Başarılı: ${res.migratedCount} eski aktif Google üyesi approvedVia="legacy" olarak işaretlendi.`);
  }
}

if (require.main === module) {
  main();
}
