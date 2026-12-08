#!/usr/bin/env node
/**
 * Yerel Form Kontrolleri ve Tarayıcı Diyalogları Denetleyicisi (check-native-controls.js)
 *
 * Aşağıdaki durumlardan herhangi biri varsa listeler ve çıkış kodu 1 ile sonlanır:
 * 1. views/ veya public/js/ içinde window.alert / window.confirm / window.prompt
 *    veya yalın alert() / confirm() / prompt() çağrısı.
 * 2. public/js/ui-file.js'in footer.ejs'de yüklenmemesi veya opt-out (data-ui-file="off")
 *    dışında kutu stiliyle bırakılmış input[type="file"] bulunması.
 * 3. views/ veya public/js/ içinde kullanılan herhangi bir form kontrol türünün
 *    (checkbox, radio, select, range, color, date, time, number, textarea, progress, meter)
 *    public/css/style.css veya theme.css içinde özel tema stiline sahip olmaması.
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

function stripJsComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function runCheck(rootDir = ROOT_DIR) {
  const issues = [];

  const themeCssPath = path.join(rootDir, 'public', 'css', 'theme.css');
  const styleCssPath = path.join(rootDir, 'public', 'css', 'style.css');
  const footerEjsPath = path.join(rootDir, 'views', 'layouts', 'footer.ejs');
  const uiFileJsPath = path.join(rootDir, 'public', 'js', 'ui-file.js');
  const uiDialogJsPath = path.join(rootDir, 'public', 'js', 'ui-dialog.js');
  const uiNumberJsPath = path.join(rootDir, 'public', 'js', 'ui-number.js');
  const uiSelectJsPath = path.join(rootDir, 'public', 'js', 'ui-select.js');
  const uiCollapseJsPath = path.join(rootDir, 'public', 'js', 'ui-collapse.js');

  const themeCss = fs.existsSync(themeCssPath) ? fs.readFileSync(themeCssPath, 'utf8') : '';
  const styleCss = fs.existsSync(styleCssPath) ? fs.readFileSync(styleCssPath, 'utf8') : '';
  const footerEjs = fs.existsSync(footerEjsPath) ? fs.readFileSync(footerEjsPath, 'utf8') : '';

  // 1) theme.css zorunlu karanlık şema & accent-color kuralları
  if (!/color-scheme\s*:\s*dark/i.test(themeCss)) {
    issues.push('public/css/theme.css: color-scheme: dark eksik.');
  }
  if (!/accent-color\s*:/i.test(themeCss)) {
    issues.push('public/css/theme.css: accent-color eksik.');
  }

  // 2) ui-file.js, ui-dialog.js, ui-number.js, ui-select.js ve ui-collapse.js yüklü olmalı
  if (!fs.existsSync(uiFileJsPath) || !footerEjs.includes('/js/ui-file.js')) {
    issues.push('public/js/ui-file.js eksik veya views/layouts/footer.ejs içinde yüklenmiyor.');
  }
  if (!fs.existsSync(uiDialogJsPath) || !footerEjs.includes('/js/ui-dialog.js')) {
    issues.push('public/js/ui-dialog.js eksik veya views/layouts/footer.ejs içinde yüklenmiyor.');
  }
  if (!fs.existsSync(uiNumberJsPath) || !footerEjs.includes('/js/ui-number.js')) {
    issues.push('public/js/ui-number.js eksik veya views/layouts/footer.ejs içinde yüklenmiyor.');
  }
  if (!fs.existsSync(uiSelectJsPath) || !footerEjs.includes('/js/ui-select.js')) {
    issues.push('public/js/ui-select.js eksik veya views/layouts/footer.ejs içinde yüklenmiyor.');
  }
  if (!fs.existsSync(uiCollapseJsPath) || !footerEjs.includes('/js/ui-collapse.js')) {
    issues.push('public/js/ui-collapse.js eksik veya views/layouts/footer.ejs içinde yüklenmiyor.');
  }

  // 3) CSS kontrol kapsama haritası
  const requiredCssCoverage = {
    checkbox: /input\[type=["']checkbox["']\][^\{]*\{[\s\S]*?appearance\s*:\s*none/i,
    radio: /input\[type=["']radio["']\][^\{]*\{[\s\S]*?appearance\s*:\s*none/i,
    select: /\bselect\b[^\{]*\{[\s\S]*?appearance\s*:\s*none/i,
    range: /input\[type=["']range["']\][^\{]*\{[\s\S]*?appearance\s*:\s*none/i,
    color: /input\[type=["']color["']\][^\{]*\{[\s\S]*?appearance\s*:\s*none/i,
    date: /input\[type=["']date["']\]/i,
    time: /input\[type=["']time["']\]/i,
    number: /input\[type=["']number["']\][\s\S]*?(?:appearance\s*:\s*textfield|-webkit-inner-spin-button)/i,
    numberUi: /\.ui-number-wrap\b/i,
    selectUi: /\.ui-select-trigger\b[\s\S]*?\.ui-select-menu\b/i,
    collapseUi: /\.ui-collapse-trigger\b/i,
    textarea: /\btextarea\s*\{[\s\S]*?resize\s*:/i,
    progress: /\bprogress\b[\s\S]*?appearance\s*:\s*none/i,
    meter: /\bmeter\b[\s\S]*?appearance\s*:\s*none/i,
    autofill: /:-webkit-autofill/i,
    fileUi: /\.ui-file-trigger\b/i,
  };

  for (const [controlType, regex] of Object.entries(requiredCssCoverage)) {
    if (!regex.test(styleCss)) {
      issues.push(`public/css/style.css: "${controlType}" için özel tema stili eksik.`);
    }
  }

  // 4) views/ ve public/js/ taraması: native alert/confirm/prompt ve stilsiz dosya seçimi
  const viewFiles = walkFiles(path.join(rootDir, 'views'), ['.ejs']);
  const jsFiles = walkFiles(path.join(rootDir, 'public', 'js'), ['.js']);

  // Native alert / confirm / prompt çağrısı taraması
  const nativeDialogRe = /\b(?:(?:window|global|globalThis|self)\.)?(alert|confirm|prompt)\s*\(/g;

  for (const file of [...jsFiles, ...viewFiles]) {
    const rel = path.relative(rootDir, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const cleaned = file.endsWith('.js') ? stripJsComments(raw) : raw;
    const lines = cleaned.split(/\r?\n/);

    lines.forEach((line, idx) => {
      // EJS şablonlarda sadece <script> veya inline event özniteliklerinde olabilir; JS dosyalarının tüm satırları taranır
      let m;
      nativeDialogRe.lastIndex = 0;
      while ((m = nativeDialogRe.exec(line)) !== null) {
        const before = line.slice(0, m.index);
        // Method tanımı/çağrısı olan obj.confirm( veya confirmDialog( / alertDialog( değilse yasak!
        if (/\b(?:confirmDialog|alertDialog)\s*$/.test(before + m[1])) continue;
        if (/[.\w$]$/.test(before) && !/(?:window|global|globalThis|self)\.$/.test(before)) continue;
        // EJS düz metin içindeki normal Türkçe/İngilizce kelimeler için <script>/on*= kontrolü
        if (file.endsWith('.ejs') && !/on\w+\s*=|<script/i.test(line) && !/(?:window|global)\./i.test(m[0])) {
          continue;
        }
        issues.push(`${rel}:${idx + 1}: Yasaklı yerel tarayıcı diyaloğu çağrısı -> ${m[0].trim()}`);
      }
    });
  }

  // input[type="file"] taraması: data-ui-file="off" değilse .form-control kalıntısı olmamalı
  const fileTagRe = /<input\b[^>]*type\s*=\s*["']file["'][^>]*>/gi;
  for (const file of viewFiles) {
    const rel = path.relative(rootDir, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = fileTagRe.exec(raw)) !== null) {
      const tag = m[0];
      const lineNum = raw.slice(0, m.index).split(/\r?\n/).length;
      const isOptOut = /data-ui-file\s*=\s*["']off["']/i.test(tag);
      const hasBoxClass = /class\s*=\s*["'][^"']*\bform-control\b[^"']*["']/i.test(tag);
      if (!isOptOut && hasBoxClass) {
        issues.push(
          `${rel}:${lineNum}: input[type="file"] üzerinde kutu sınıfı (.form-control) kalmış; kutusuz ui-file görünümünü bozar.`
        );
      }
    }
  }

  // Tüm views içindeki input type'larının kapsandığını doğrula
  const discoveredTypes = new Set();
  const inputTypeRe = /<input\b[^>]*type\s*=\s*["']([^"']+)["'][^>]*>/gi;
  for (const file of viewFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = inputTypeRe.exec(raw)) !== null) {
      const t = String(m[1] || '').toLowerCase();
      if (['file', 'checkbox', 'radio', 'range', 'color', 'date', 'time', 'number'].includes(t)) {
        discoveredTypes.add(t);
      }
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    checkedViews: viewFiles.length,
    checkedJs: jsFiles.length,
    discoveredTypes: Array.from(discoveredTypes),
  };
}

if (require.main === module) {
  const result = runCheck(ROOT_DIR);
  if (!result.ok) {
    console.error('❌ Yerel form kontrolü / diyalog denetimi BAŞARISIZ:');
    result.issues.forEach((msg) => console.error(`  - ${msg}`));
    process.exit(1);
  }
  console.log(
    `✅ Yerel kontrol denetimi temiz: ${result.checkedViews} view, ${result.checkedJs} JS dosyası tarandı; 0 stilsiz kontrol, 0 alert/confirm/prompt.`
  );
  process.exit(0);
}

module.exports = { runCheck };
