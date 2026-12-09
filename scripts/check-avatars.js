#!/usr/bin/env node
/**
 * Ortak Avatar Bileşeni ve Çakışma Önleme Denetleyicisi (scripts/check-avatars.js)
 *
 * Aşağıdaki durumlardan herhangi biri varsa listeler ve çıkış kodu 1 ile sonlanır:
 * 1. views/partials/ui-avatar.ejs, public/js/ui-avatar.js veya footer.ejs kaydının eksik olması.
 * 2. public/css/style.css içinde .ui-avatar temel kuralları ve boyut sınıflarının eksik olması.
 * 3. views/ veya public/js/ içinde ortak bileşen (ui-avatar-img / UiAvatar) DIŞINDA
 *    "<img ... avatar ..." biçiminde el yapımı profil fotoğrafı kullanımı.
 * 4. public/css/ içinde .avatar-stack DIŞINDA herhangi bir avatar veya halka seçicisinde
 *    negatif margin veya negatif inset kuralı bulunması.
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', '.sessions', 'vendor'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

function stripJsComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function runAvatarCheck(rootDir = ROOT_DIR) {
  const issues = [];

  const partialPath = path.join(rootDir, 'views', 'partials', 'ui-avatar.ejs');
  const scriptPath = path.join(rootDir, 'public', 'js', 'ui-avatar.js');
  const footerPath = path.join(rootDir, 'views', 'layouts', 'footer.ejs');
  const stylePath = path.join(rootDir, 'public', 'css', 'style.css');

  if (!fs.existsSync(partialPath)) {
    issues.push('views/partials/ui-avatar.ejs eksik.');
  }
  if (!fs.existsSync(scriptPath)) {
    issues.push('public/js/ui-avatar.js eksik.');
  }
  const footerEjs = fs.existsSync(footerPath) ? fs.readFileSync(footerPath, 'utf8') : '';
  if (!footerEjs.includes('/js/ui-avatar.js')) {
    issues.push('public/js/ui-avatar.js, views/layouts/footer.ejs içinde yüklenmiyor.');
  }

  const styleCss = fs.existsSync(stylePath) ? fs.readFileSync(stylePath, 'utf8') : '';
  const requiredCss = [
    ['.ui-avatar temel', /\.ui-avatar\s*\{[\s\S]*?overflow\s*:\s*hidden/i],
    ['.ui-avatar--xs', /\.ui-avatar--xs\s*\{/i],
    ['.ui-avatar--sm', /\.ui-avatar--sm\s*\{/i],
    ['.ui-avatar--md', /\.ui-avatar--md\s*\{/i],
    ['.ui-avatar--lg', /\.ui-avatar--lg\s*\{/i],
    ['.ui-avatar--xl', /\.ui-avatar--xl\s*\{/i],
    ['.ui-avatar-img object-fit', /\.ui-avatar-img\s*\{[\s\S]*?object-fit\s*:\s*cover/i],
    ['.avatar-stack', /\.avatar-stack\s*\{/i],
  ];
  for (const [label, re] of requiredCss) {
    if (!re.test(styleCss)) {
      issues.push(`public/css/style.css: "${label}" kuralı eksik.`);
    }
  }

  // 1) views/**/*.ejs ve public/js/*.js içinde bileşen dışı <img ... avatar ...> taraması
  const viewFiles = walkFiles(path.join(rootDir, 'views'), ['.ejs']);
  const jsFiles = walkFiles(path.join(rootDir, 'public', 'js'), ['.js']);
  const imgTagRe = /<img\b[^>]*>/gi;

  for (const file of [...viewFiles, ...jsFiles]) {
    const rel = path.relative(rootDir, file).replace(/\\/g, '/');
    if (rel === 'views/partials/ui-avatar.ejs' || rel === 'public/js/ui-avatar.js') {
      continue;
    }
    const raw = fs.readFileSync(file, 'utf8');
    const content = file.endsWith('.js') ? stripJsComments(raw) : raw;
    let match;
    while ((match = imgTagRe.exec(content)) !== null) {
      const tag = match[0];
      // Avatar ile ilgili bir img etiketi mi? (src/class/alt/id içinde avatar geçiyor mu?)
      if (!/avatar/i.test(tag)) continue;
      // Ortak bileşen sınıfını taşıyorsa geçerli (chat.js / ui-people-picker.js yedek iç yolu dahil)
      if (/\bui-avatar-img\b/i.test(tag)) continue;
      const lineNum = content.slice(0, match.index).split(/\r?\n/).length;
      issues.push(`${rel}:${lineNum} — Ortak ui-avatar bileşeni dışında <img ... avatar> kullanımı bulundu.`);
    }
  }

  // 2) public/css/*.css içinde .avatar-stack dışında negatif margin veya negatif inset kontrolü
  const cssFiles = walkFiles(path.join(rootDir, 'public', 'css'), ['.css']);
  const ruleBlockRe = /([^{}@]+)\{([^{}]+)\}/g;

  for (const cssFile of cssFiles) {
    const rel = path.relative(rootDir, cssFile).replace(/\\/g, '/');
    const cleaned = stripCssComments(fs.readFileSync(cssFile, 'utf8'));
    let m;
    while ((m = ruleBlockRe.exec(cleaned)) !== null) {
      const selector = m[1].trim();
      const body = m[2];
      // Avatar veya halka seçicisi mi?
      if (!/(avatar|chat-ring|ui-pp-row|ui-pp-avatar)/i.test(selector)) continue;
      // Bilinçli yatay yığın (.avatar-stack) hariç
      if (/\.avatar-stack\b/i.test(selector)) continue;

      const negMargin = /\bmargin(?:-(?:top|right|bottom|left))?\s*:\s*[^;]*-\d/i.exec(body);
      if (negMargin) {
        const lineNum = cleaned.slice(0, m.index).split(/\r?\n/).length;
        issues.push(`${rel}:${lineNum} — "${selector}" seçicisinde .avatar-stack dışında negatif margin bulundu (${negMargin[0].trim()}).`);
      }
      const negInset = /\binset(?:-(?:block|inline)(?:-(?:start|end))?)?\s*:\s*[^;]*-\d/i.exec(body);
      if (negInset) {
        const lineNum = cleaned.slice(0, m.index).split(/\r?\n/).length;
        issues.push(`${rel}:${lineNum} — "${selector}" seçicisinde negatif inset bulundu (${negInset[0].trim()}).`);
      }
    }
  }

  return {
    ok: issues.length === 0,
    checkedViews: viewFiles.length,
    checkedJs: jsFiles.length,
    checkedCss: cssFiles.length,
    issues,
  };
}

if (require.main === module) {
  const result = runAvatarCheck(ROOT_DIR);
  if (!result.ok) {
    console.error(`❌ Avatar denetimi ${result.issues.length} sorun buldu:`);
    result.issues.forEach((msg) => console.error(`  - ${msg}`));
    process.exit(1);
  }
  console.log(
    `✅ Avatar denetimi geçti (${result.checkedViews} view, ${result.checkedJs} JS, ${result.checkedCss} CSS; 0 bileşen dışı avatar, 0 negatif taşma kuralı).`
  );
  process.exit(0);
}

module.exports = { runAvatarCheck };
