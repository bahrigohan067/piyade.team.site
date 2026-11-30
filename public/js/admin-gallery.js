/**
 * ==============================================================================
 * 📸 PIYADE WORLD — ANILARIMIZ YÖNETİM PANELİ İSTEMCİSİ (admin-gallery.js)
 * ==============================================================================
 * - Kutusuz ui-file.js dosya seçici + sayfa genelinde sürükle-bırak
 * - Çoklu dosya kuyruğu (fotoğraflar otomatik işlenip yüklenir, uzun/büyük/MOV
 *   videolar için tarayıcı kırpma editörü sırayla açılır)
 * - Kısa MP4/WebM (<=10 sn, <=12 MB) için "Olduğu gibi kullan" / "Optimize et"
 * - Çift tutamaçlı 1–10 sn video kırpıcı, ~12 kare film şeridi, kapak karesi
 *   seçimi, kalite seçimi, odak noktası, iptal edilebilir kodlama + Orbital Loader
 * - Kart sürükle-bırak + klavye yön düğmeleriyle sıralama
 * - Odak noktası seçici modal (0.62 / 1.33 / 1.80 canlı kırpma önizleme)
 * - Silme onayı: ui-dialog.js confirmDialog({ variant: 'danger' })
 * - Halka açık anasayfa şeridi canlı önizleme modalı
 * ==============================================================================
 */
(function () {
  'use strict';

  function initAdminGallery() {
    const pageEl = document.getElementById('adminGalleryPage');
    const bootEl = document.getElementById('adminGalleryBootstrap');
    if (!pageEl || !bootEl) return;

    const proc = window.GalleryProcessor;
    if (!proc) return;

    let boot;
    try {
      boot = JSON.parse(bootEl.textContent || '{}');
    } catch (_) {
      return;
    }

    const i18n = boot.i18n || {};
    const csrfToken = boot.csrfToken || '';
    let idempotencyKey = boot.idempotencyKey || '';
    let adminData = boot.adminData || { items: [], count: 0, maxItems: 50, totalBytes: 0, maxBytes: 400 * 1024 * 1024 };
    let publicItems = Array.isArray(boot.publicItems) ? boot.publicItems : [];
    const beltConfig = boot.beltConfig || {};

    // DOM Referansları
    const fileInput = document.getElementById('galleryFileInput');
    const feedbackEl = document.getElementById('adminGalleryFeedback');
    const feedbackText = document.getElementById('adminGalleryFeedbackText');
    const quotaBadge = document.getElementById('galleryQuotaBadge');
    const quotaText = document.getElementById('galleryQuotaText');
    const quotaPercent = document.getElementById('galleryQuotaPercent');
    const quotaTrack = document.getElementById('galleryQuotaBarTrack');
    const quotaFill = document.getElementById('galleryQuotaBarFill');
    const queueBadge = document.getElementById('galleryQueueBadge');
    const gridHeading = document.getElementById('galleryGridHeading');
    const emptyEl = document.getElementById('adminGalleryEmpty');
    const gridEl = document.getElementById('adminGalleryGrid');
    const auditBody = document.getElementById('adminGalleryAuditBody');
    const dropOverlay = document.getElementById('galleryDropOverlay');

    // Kısa Video Karar Çubuğu
    const shortBox = document.getElementById('shortVideoDecisionBox');
    const shortMeta = document.getElementById('shortVideoDecisionMeta');
    const shortUseRawBtn = document.getElementById('shortVideoUseRawBtn');
    const shortOptimizeBtn = document.getElementById('shortVideoOptimizeBtn');
    const shortCancelBtn = document.getElementById('shortVideoCancelBtn');

    // Odak Modalı
    const focusModal = document.getElementById('galleryFocusModal');
    const focusStage = document.getElementById('galleryFocusStage');
    const focusSrcImg = document.getElementById('galleryFocusSourceImg');
    const focusCrosshair = document.getElementById('galleryFocusCrosshair');
    const focusSamplePortrait = document.getElementById('galleryFocusSamplePortrait');
    const focusSampleStandard = document.getElementById('galleryFocusSampleStandard');
    const focusSampleWide = document.getElementById('galleryFocusSampleWide');
    const focusSaveBtn = document.getElementById('galleryFocusSaveBtn');
    const focusCancelBtn = document.getElementById('galleryFocusCancelBtn');
    const focusCloseBtn = document.getElementById('galleryFocusCloseBtn');

    // Önizleme Modalı
    const openPreviewBtn = document.getElementById('openPublicPreviewBtn');
    const previewModal = document.getElementById('galleryPreviewModal');
    const previewMount = document.getElementById('galleryPreviewMount');
    const previewCloseBtn = document.getElementById('galleryPreviewCloseBtn');
    const previewFooterCloseBtn = document.getElementById('galleryPreviewFooterCloseBtn');

    // Kırpma Editörü Modalı
    const trimModal = document.getElementById('galleryTrimModal');
    const trimUnsupportedBanner = document.getElementById('trimUnsupportedBanner');
    const trimVideoWrap = document.getElementById('trimVideoFocusWrap');
    const trimVideo = document.getElementById('trimPreviewVideo');
    const trimFocusCrosshair = document.getElementById('trimFocusCrosshair');
    const trimFocusHintText = document.getElementById('trimFocusHintText');
    const trimPlayBtn = document.getElementById('trimPlayToggleBtn');
    const trimCurrentTimeText = document.getElementById('trimCurrentTimeText');
    const trimRangeSummaryText = document.getElementById('trimRangeSummaryText');
    const trimTimeline = document.getElementById('trimTimeline');
    const trimFilmstrip = document.getElementById('trimFilmstrip');
    const trimShadeLeft = document.getElementById('trimShadeLeft');
    const trimShadeRight = document.getElementById('trimShadeRight');
    const trimWindow = document.getElementById('trimWindow');
    const trimStartHandle = document.getElementById('trimStartHandle');
    const trimEndHandle = document.getElementById('trimEndHandle');
    const trimPlayhead = document.getElementById('trimPlayhead');
    const trimPosterPreview = document.getElementById('trimPosterPreview');
    const trimSetPosterBtn = document.getElementById('trimSetPosterBtn');
    const trimQualitySelect = document.getElementById('trimQualitySelect');
    const trimEstimatedSizeText = document.getElementById('trimEstimatedSizeText');
    const trimProgressBox = document.getElementById('trimEncodingProgressBox');
    const trimEncodingStatusText = document.getElementById('trimEncodingStatusText');
    const trimEncodingEtaText = document.getElementById('trimEncodingEtaText');
    const trimEncodingBarFill = document.getElementById('trimEncodingBarFill');
    const trimPrepareBtn = document.getElementById('galleryTrimPrepareBtn');
    const trimCancelBtn = document.getElementById('galleryTrimCancelBtn');
    const trimCloseBtn = document.getElementById('galleryTrimCloseBtn');

    let fileQueue = [];
    let processingQueue = false;
    let focusState = { itemId: null, x: 0.5, y: 0.5 };
    let previewInstances = [];
    let draggedItemId = null;

    // =========================================================================
    // YARDIMCILAR & GERİ BİLDİRİM
    // =========================================================================
    function showFeedback(message, type = 'success') {
      if (!feedbackEl || !feedbackText) return;
      feedbackEl.classList.remove('alert-success', 'alert-danger', 'alert-warning');
      feedbackEl.classList.add(type === 'error' ? 'alert-danger' : type === 'warning' ? 'alert-warning' : 'alert-success');
      feedbackText.textContent = message || '';
      feedbackEl.hidden = !message;
    }

    function updateQueueBadge() {
      if (!queueBadge) return;
      if (fileQueue.length > 0) {
        queueBadge.textContent = (i18n.queueRemaining || '{count}').replace('{count}', String(fileQueue.length));
        queueBadge.hidden = false;
      } else {
        queueBadge.hidden = true;
      }
    }

    function getOrbital() {
      return window.NexusOrbitalOverlay || null;
    }

    async function ensureFreshIdempotencyKey() {
      if (idempotencyKey && idempotencyKey.length >= 8) return idempotencyKey;
      try {
        const resp = await fetch('/yonetim/anilar/api/idempotency-key', {
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
        });
        const data = await resp.json();
        if (data && data.ok && data.idempotencyKey) {
          idempotencyKey = data.idempotencyKey;
        }
      } catch (_) {}
      return idempotencyKey;
    }

    function applyServerPayload(payload) {
      if (!payload) return;
      if (payload.nextIdempotencyKey) {
        idempotencyKey = payload.nextIdempotencyKey;
      }
      if (payload.adminData) {
        adminData = payload.adminData;
      }
      if (Array.isArray(payload.publicItems)) {
        publicItems = payload.publicItems;
      }
      renderQuota();
      renderGrid();
      if (Array.isArray(payload.auditLogs)) {
        renderAuditLogs(payload.auditLogs);
      }
    }

    function renderQuota() {
      const st = adminData.stats || adminData;
      const count = Number.isFinite(Number(st.count)) ? Number(st.count) : (Array.isArray(adminData.items) ? adminData.items.length : 0);
      const maxItems = Number.isFinite(Number(st.maxItems)) ? Number(st.maxItems) : 50;
      const totalBytes = Number(st.totalBytes) || 0;
      const maxBytes = Number(st.maxBytes) || 400 * 1024 * 1024;
      const usedMb = Math.round((totalBytes / (1024 * 1024)) * 10) / 10;
      const maxMb = Math.round(maxBytes / (1024 * 1024));
      const pct = Math.min(100, Math.max(Math.round((totalBytes / maxBytes) * 100), Math.round((count / maxItems) * 100)));

      const summary = (i18n.quotaBarSummary || '{count} / {maxItems} • {usedMb} MB / {maxMb} MB')
        .replace('{count}', String(count))
        .replace('{maxItems}', String(maxItems))
        .replace('{usedMb}', String(usedMb))
        .replace('{maxMb}', String(maxMb));

      if (quotaBadge) quotaBadge.textContent = summary;
      if (quotaText) quotaText.textContent = summary;
      if (quotaPercent) quotaPercent.textContent = `${pct}%`;
      if (quotaTrack) quotaTrack.setAttribute('aria-valuenow', String(pct));
      if (quotaFill) {
        quotaFill.style.width = `${pct}%`;
        quotaFill.classList.toggle('is-near-full', pct >= 85);
      }
      if (gridHeading) {
        gridHeading.textContent = `🖼️ ${(i18n.gridHeading || '({count})').replace('{count}', String(count))}`;
      }
    }

    function renderGrid() {
      if (!gridEl || !emptyEl) return;
      const items = Array.isArray(adminData.items) ? adminData.items : [];
      emptyEl.hidden = items.length > 0;
      gridEl.hidden = items.length === 0;
      gridEl.innerHTML = '';

      items.forEach((it, idx) => {
        const article = document.createElement('article');
        article.className = 'admin-gallery-item';
        article.setAttribute('role', 'listitem');
        article.setAttribute('draggable', 'true');
        article.dataset.itemId = it.id;
        article.dataset.itemIndex = String(idx);

        const fx = it.focus && Number.isFinite(Number(it.focus.x)) ? Math.round(Number(it.focus.x) * 100) : 50;
        const fy = it.focus && Number.isFinite(Number(it.focus.y)) ? Math.round(Number(it.focus.y) * 100) : 50;
        const thumbSrc = it.type === 'video' ? (it.poster || it.posterUrl || '') : it.src;
        const durText = it.type === 'video' && it.durationMs ? ` • ${(it.durationMs / 1000).toFixed(1)}s` : '';

        const thumbBtn = document.createElement('button');
        thumbBtn.type = 'button';
        thumbBtn.className = 'admin-gallery-thumb-btn';
        thumbBtn.dataset.action = 'focus';
        thumbBtn.dataset.itemId = it.id;
        thumbBtn.setAttribute('data-fx', 'off');
        thumbBtn.setAttribute('aria-label', i18n.focusBtnAria || 'Focus');

        const img = document.createElement('img');
        img.src = thumbSrc;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.className = 'admin-gallery-thumb-img';
        img.style.objectPosition = `${fx}% ${fy}%`;

        const dot = document.createElement('span');
        dot.className = 'admin-gallery-focus-dot';
        dot.style.left = `${fx}%`;
        dot.style.top = `${fy}%`;
        dot.setAttribute('aria-hidden', 'true');

        const pill = document.createElement('span');
        pill.className = 'admin-gallery-type-pill';
        pill.textContent = `${it.type === 'video' ? `🎬 ${i18n.typeVideo || 'Video'}` : `🖼️ ${i18n.typePhoto || 'Photo'}`}${durText}`;

        thumbBtn.append(img, dot, pill);

        const metaRow = document.createElement('div');
        metaRow.className = 'admin-gallery-item-meta';
        const dimsSpan = document.createElement('span');
        dimsSpan.className = 'admin-gallery-item-dims';
        dimsSpan.textContent = `${it.w}×${it.h} • ${proc.formatBytes((Number(it.bytes) || 0) + (Number(it.posterBytes) || 0))}`;
        const orderSpan = document.createElement('span');
        orderSpan.className = 'admin-gallery-item-order';
        orderSpan.textContent = `#${idx + 1}`;
        metaRow.append(dimsSpan, orderSpan);

        const actionsRow = document.createElement('div');
        actionsRow.className = 'admin-gallery-item-actions';

        const moveGroup = document.createElement('div');
        moveGroup.className = 'admin-gallery-move-group';

        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'btn btn-secondary btn-xs';
        prevBtn.dataset.action = 'move-prev';
        prevBtn.dataset.itemId = it.id;
        prevBtn.setAttribute('data-fx', 'off');
        prevBtn.setAttribute('aria-label', i18n.movePrevAria || 'Move earlier');
        prevBtn.title = i18n.movePrevAria || 'Move earlier';
        prevBtn.textContent = '←';
        prevBtn.disabled = idx === 0;

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'btn btn-secondary btn-xs';
        nextBtn.dataset.action = 'move-next';
        nextBtn.dataset.itemId = it.id;
        nextBtn.setAttribute('data-fx', 'off');
        nextBtn.setAttribute('aria-label', i18n.moveNextAria || 'Move later');
        nextBtn.title = i18n.moveNextAria || 'Move later';
        nextBtn.textContent = '→';
        nextBtn.disabled = idx === items.length - 1;

        moveGroup.append(prevBtn, nextBtn);

        const focusBtn = document.createElement('button');
        focusBtn.type = 'button';
        focusBtn.className = 'btn btn-secondary btn-xs';
        focusBtn.dataset.action = 'focus';
        focusBtn.dataset.itemId = it.id;
        focusBtn.setAttribute('data-fx', 'off');
        focusBtn.textContent = `🎯 ${i18n.focusBtn || 'Focus'}`;

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-danger btn-xs';
        delBtn.dataset.action = 'delete';
        delBtn.dataset.itemId = it.id;
        delBtn.setAttribute('data-fx', 'off');
        delBtn.setAttribute('aria-label', i18n.deleteBtnAria || 'Delete');
        delBtn.textContent = `🗑️ ${i18n.deleteBtn || 'Delete'}`;

        actionsRow.append(moveGroup, focusBtn, delBtn);
        article.append(thumbBtn, metaRow, actionsRow);
        gridEl.appendChild(article);
      });
    }

    function renderAuditLogs(logs) {
      if (!auditBody) return;
      auditBody.innerHTML = '';
      if (!Array.isArray(logs) || logs.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 4;
        td.className = 'text-muted';
        td.textContent = '—';
        tr.appendChild(td);
        auditBody.appendChild(tr);
        return;
      }
      const locale = boot.lang === 'en' ? 'en-US' : 'tr-TR';
      const actionMap = {
        add: i18n.auditActionAdd || 'Add',
        delete: i18n.auditActionDelete || 'Delete',
        reorder: i18n.auditActionReorder || 'Reorder',
        focus: i18n.auditActionFocus || 'Focus',
      };
      logs.forEach((entry) => {
        const tr = document.createElement('tr');
        const tdTime = document.createElement('td');
        const tsVal = entry.at || entry.ts;
        try {
          tdTime.textContent = tsVal
            ? new Intl.DateTimeFormat(locale, {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              }).format(new Date(tsVal))
            : '—';
        } catch (_) {
          tdTime.textContent = String(tsVal || '—');
        }
        const tdActor = document.createElement('td');
        const code = document.createElement('code');
        code.textContent = entry.actorId || '—';
        tdActor.appendChild(code);

        const tdAction = document.createElement('td');
        tdAction.textContent = actionMap[entry.action] || entry.action || '—';

        const tdType = document.createElement('td');
        if (entry.itemType) {
          tdType.textContent = entry.itemType === 'video' ? i18n.typeVideo || 'Video' : i18n.typePhoto || 'Photo';
        } else if (entry.count) {
          tdType.textContent = String(entry.count);
        } else {
          tdType.textContent = '—';
        }

        tr.append(tdTime, tdActor, tdAction, tdType);
        auditBody.appendChild(tr);
      });
    }

    // =========================================================================
    // SUNUCUYA XHR YÜKLEME (CSRF + IDEMPOTENCY + ORBITAL LOADER)
    // =========================================================================
    function uploadMediaXhr({ mediaBlob, mediaFilename, posterBlob, posterFilename, meta }) {
      return new Promise(async (resolve, reject) => {
        const idemKey = await ensureFreshIdempotencyKey();
        const orbital = getOrbital();
        if (orbital) orbital.openUploading(i18n.loaderUploading || 'Uploading…');

        const formData = new FormData();
        formData.append('file', mediaBlob, mediaFilename);
        if (posterBlob) {
          formData.append('poster', posterBlob, posterFilename || 'poster.webp');
        }
        formData.append('meta', JSON.stringify(meta || {}));
        formData.append('_idempotencyKey', idemKey);

        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/yonetim/anilar/api/yukle', true);
        xhr.setRequestHeader('X-CSRF-Token', csrfToken);
        xhr.setRequestHeader('X-Idempotency-Key', idemKey);
        xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.withCredentials = true;

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
            if (orbital) orbital.setProgress(pct);
          }
        };

        xhr.upload.onload = () => {
          if (orbital) orbital.switchToForwarding(i18n.loaderSaving || 'Saving…');
        };

        xhr.onreadystatechange = () => {
          if (xhr.readyState !== 4) return;
          let json = null;
          try {
            json = JSON.parse(xhr.responseText || '{}');
          } catch (_) {
            json = null;
          }
          if (json && json.nextIdempotencyKey) {
            idempotencyKey = json.nextIdempotencyKey;
          } else {
            idempotencyKey = '';
          }

          if (xhr.status >= 200 && xhr.status < 300 && json && json.ok) {
            applyServerPayload(json);
            if (orbital) {
              orbital.switchToSuccess(i18n.loaderSuccess || 'Success!');
              setTimeout(() => orbital.close(), 650);
            }
            resolve(json);
          } else {
            const errMsg = (json && json.error) || i18n.errGeneric || 'Upload failed.';
            if (orbital) {
              orbital.switchToError(i18n.loaderErrorTitle || 'Upload Failed', errMsg);
            }
            reject(new Error(errMsg));
          }
        };

        xhr.onerror = () => {
          idempotencyKey = '';
          const errMsg = i18n.errGeneric || 'Network error.';
          if (orbital) orbital.switchToError(i18n.loaderErrorTitle || 'Upload Failed', errMsg);
          reject(new Error(errMsg));
        };

        xhr.send(formData);
      });
    }

    // =========================================================================
    // KISA VİDEO KARAR KUTUSU & TARAYICI KIRPMA EDİTÖRÜ
    // =========================================================================
    function askShortVideoDecision(file, durationSec) {
      return new Promise((resolve) => {
        if (!shortBox) {
          resolve('raw');
          return;
        }
        shortMeta.textContent = (i18n.shortVideoMeta || '{name} • {duration}s • {size}')
          .replace('{name}', file.name || 'video')
          .replace('{duration}', durationSec.toFixed(1))
          .replace('{size}', proc.formatBytes(file.size));
        shortBox.hidden = false;
        shortUseRawBtn.focus();

        const cleanup = (choice) => {
          shortBox.hidden = true;
          shortUseRawBtn.removeEventListener('click', onRaw);
          shortOptimizeBtn.removeEventListener('click', onOpt);
          shortCancelBtn.removeEventListener('click', onCancel);
          resolve(choice);
        };
        const onRaw = () => cleanup('raw');
        const onOpt = () => cleanup('optimize');
        const onCancel = () => cleanup('cancel');

        shortUseRawBtn.addEventListener('click', onRaw);
        shortOptimizeBtn.addEventListener('click', onOpt);
        shortCancelBtn.addEventListener('click', onCancel);
      });
    }

    function openVideoTrimEditor(file, meta) {
      return new Promise((resolve) => {
        if (!trimModal || !trimVideo) {
          resolve(null);
          return;
        }

        const supported = proc.isBrowserVideoEditSupported();
        const objectUrl = URL.createObjectURL(file);
        const filmstripAbort = new AbortController();
        let exportAbort = null;
        let isEncoding = false;
        let posterData = null;

        const totalSec = meta.duration;
        let win = proc.clampTrimWindow(0, Math.min(totalSec, 10), totalSec, { movedHandle: 'init' });
        let trimFocus = { x: 0.5, y: 0.5 };
        let dragMode = null; // 'start' | 'end' | 'window'
        let dragOriginX = 0;
        let dragOriginStart = 0;
        let dragOriginEnd = 0;

        trimUnsupportedBanner.hidden = supported;
        trimPrepareBtn.disabled = !supported;
        trimProgressBox.hidden = true;
        trimEncodingBarFill.style.width = '0%';
        trimEncodingEtaText.textContent = '';
        trimFilmstrip.innerHTML = '';
        trimPosterPreview.src = '';
        trimQualitySelect.value = 'medium';
        trimFocusCrosshair.style.left = '50%';
        trimFocusCrosshair.style.top = '50%';
        updateFocusHint();

        trimVideo.src = objectUrl;
        trimVideo.muted = true;
        trimModal.hidden = false;
        document.body.classList.add('is-modal-open');

        function updateFocusHint() {
          const px = Math.round(trimFocus.x * 100);
          const py = Math.round(trimFocus.y * 100);
          trimFocusCrosshair.style.left = `${px}%`;
          trimFocusCrosshair.style.top = `${py}%`;
          trimFocusHintText.textContent = (i18n.trimFocusHint || '({x}%, {y}%)')
            .replace('{x}', String(px))
            .replace('{y}', String(py));
        }

        function updateTrimUi() {
          const sPct = totalSec > 0 ? (win.start / totalSec) * 100 : 0;
          const ePct = totalSec > 0 ? (win.end / totalSec) * 100 : 100;
          trimShadeLeft.style.width = `${sPct}%`;
          trimShadeRight.style.width = `${Math.max(0, 100 - ePct)}%`;
          trimWindow.style.left = `${sPct}%`;
          trimWindow.style.width = `${Math.max(1, ePct - sPct)}%`;

          trimRangeSummaryText.textContent = (i18n.trimRangeLabel || '{start} – {end} ({dur}s)')
            .replace('{start}', proc.formatSeconds(win.start))
            .replace('{end}', proc.formatSeconds(win.end))
            .replace('{dur}', win.duration.toFixed(1));

          const estBytes = proc.estimateVideoBytes(win.duration, trimQualitySelect.value);
          trimEstimatedSizeText.textContent = (i18n.trimEstimatedSize || '~{size} / 12 MB').replace(
            '{size}',
            proc.formatBytes(estBytes)
          );
          trimEstimatedSizeText.classList.toggle('is-over-limit', estBytes > proc.LIMITS.MAX_VIDEO_BYTES);
        }

        function updatePlayhead() {
          const t = Number(trimVideo.currentTime) || 0;
          trimCurrentTimeText.textContent = proc.formatSeconds(t);
          const pct = totalSec > 0 ? Math.min(100, Math.max(0, (t / totalSec) * 100)) : 0;
          trimPlayhead.style.left = `${pct}%`;
          if (!trimVideo.paused && t >= win.end - 0.03) {
            trimVideo.currentTime = win.start;
          }
        }

        function syncPlayBtn() {
          trimPlayBtn.textContent = trimVideo.paused
            ? `▶ ${i18n.trimPlayBtn || 'Play'}`
            : `⏸ ${i18n.trimPauseBtn || 'Pause'}`;
        }

        const onTimeUpdate = () => updatePlayhead();
        const onPlayState = () => syncPlayBtn();

        const onTogglePlay = () => {
          if (isEncoding) return;
          if (trimVideo.paused) {
            if (trimVideo.currentTime < win.start || trimVideo.currentTime >= win.end - 0.05) {
              trimVideo.currentTime = win.start;
            }
            trimVideo.play().catch(() => {});
          } else {
            trimVideo.pause();
          }
        };

        const onVideoFocusClick = (ev) => {
          if (isEncoding) return;
          const rect = trimVideo.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          trimFocus = {
            x: Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width)),
            y: Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height)),
          };
          updateFocusHint();
        };

        const captureCurrentPoster = async () => {
          try {
            const p = await proc.captureVideoFrameAsPoster(trimVideo);
            posterData = p;
            trimPosterPreview.src = p.dataUrl;
          } catch (_) {}
        };

        const onSetPoster = () => {
          if (isEncoding) return;
          captureCurrentPoster();
        };

        const onQualityChange = () => updateTrimUi();

        const onPointerDownTimeline = (ev) => {
          if (isEncoding) return;
          if (ev.target === trimStartHandle) dragMode = 'start';
          else if (ev.target === trimEndHandle) dragMode = 'end';
          else if (ev.target === trimWindow) dragMode = 'window';
          else return;

          ev.preventDefault();
          dragOriginX = ev.clientX;
          dragOriginStart = win.start;
          dragOriginEnd = win.end;
          trimTimeline.setPointerCapture && trimTimeline.setPointerCapture(ev.pointerId);
        };

        const onPointerMoveTimeline = (ev) => {
          if (!dragMode) return;
          const rect = trimTimeline.getBoundingClientRect();
          if (!rect.width || totalSec <= 0) return;
          const deltaSec = ((ev.clientX - dragOriginX) / rect.width) * totalSec;

          if (dragMode === 'start') {
            win = proc.clampTrimWindow(dragOriginStart + deltaSec, dragOriginEnd, totalSec, { movedHandle: 'start' });
            trimVideo.currentTime = win.start;
          } else if (dragMode === 'end') {
            win = proc.clampTrimWindow(dragOriginStart, dragOriginEnd + deltaSec, totalSec, { movedHandle: 'end' });
            trimVideo.currentTime = Math.max(win.start, win.end - 0.1);
          } else if (dragMode === 'window') {
            win = proc.clampTrimWindow(dragOriginStart + deltaSec, dragOriginEnd + deltaSec, totalSec, { movedHandle: 'window' });
            trimVideo.currentTime = win.start;
          }
          updateTrimUi();
          updatePlayhead();
        };

        const onPointerUpTimeline = () => {
          dragMode = null;
        };

        const onHandleKeyDown = (handle) => (ev) => {
          if (isEncoding) return;
          const step = ev.shiftKey ? 1 : 0.25;
          if (ev.key === 'ArrowLeft') {
            ev.preventDefault();
            win =
              handle === 'start'
                ? proc.clampTrimWindow(win.start - step, win.end, totalSec, { movedHandle: 'start' })
                : proc.clampTrimWindow(win.start, win.end - step, totalSec, { movedHandle: 'end' });
            trimVideo.currentTime = handle === 'start' ? win.start : win.end;
            updateTrimUi();
          } else if (ev.key === 'ArrowRight') {
            ev.preventDefault();
            win =
              handle === 'start'
                ? proc.clampTrimWindow(win.start + step, win.end, totalSec, { movedHandle: 'start' })
                : proc.clampTrimWindow(win.start, win.end + step, totalSec, { movedHandle: 'end' });
            trimVideo.currentTime = handle === 'start' ? win.start : win.end;
            updateTrimUi();
          }
        };

        const onStartKey = onHandleKeyDown('start');
        const onEndKey = onHandleKeyDown('end');

        const cleanupAndClose = (result) => {
          filmstripAbort.abort();
          if (exportAbort) exportAbort.abort();
          trimVideo.pause();
          trimVideo.removeEventListener('timeupdate', onTimeUpdate);
          trimVideo.removeEventListener('play', onPlayState);
          trimVideo.removeEventListener('pause', onPlayState);
          trimPlayBtn.removeEventListener('click', onTogglePlay);
          trimVideoWrap.removeEventListener('click', onVideoFocusClick);
          trimSetPosterBtn.removeEventListener('click', onSetPoster);
          trimQualitySelect.removeEventListener('change', onQualityChange);
          trimTimeline.removeEventListener('pointerdown', onPointerDownTimeline);
          window.removeEventListener('pointermove', onPointerMoveTimeline);
          window.removeEventListener('pointerup', onPointerUpTimeline);
          trimStartHandle.removeEventListener('keydown', onStartKey);
          trimEndHandle.removeEventListener('keydown', onEndKey);
          trimPrepareBtn.removeEventListener('click', onPrepare);
          trimCancelBtn.removeEventListener('click', onCancel);
          trimCloseBtn.removeEventListener('click', onCancel);
          document.removeEventListener('keydown', onEsc);

          trimVideo.removeAttribute('src');
          try {
            trimVideo.load();
          } catch (_) {}
          URL.revokeObjectURL(objectUrl);

          trimModal.hidden = true;
          document.body.classList.remove('is-modal-open');
          resolve(result);
        };

        const onCancel = () => {
          if (isEncoding && exportAbort) {
            exportAbort.abort();
          }
          cleanupAndClose(null);
        };

        const onEsc = (ev) => {
          if (ev.key === 'Escape') {
            ev.preventDefault();
            onCancel();
          }
        };

        const onPrepare = async () => {
          if (!supported || isEncoding) return;
          isEncoding = true;
          trimVideo.pause();
          trimPrepareBtn.disabled = true;
          trimQualitySelect.disabled = true;
          trimSetPosterBtn.disabled = true;
          trimProgressBox.hidden = false;
          trimEncodingStatusText.textContent = i18n.trimEncodingStatus || 'Preparing video…';
          trimEncodingEtaText.textContent = '';
          trimEncodingBarFill.style.width = '2%';

          exportAbort = new AbortController();
          try {
            // Kapak seçilmemişse seçimin ilk karesinden üret
            if (!posterData) {
              posterData = await proc.extractPosterAtTime(objectUrl, win.start);
            }

            const exported = await proc.exportTrimmedVideo({
              videoUrl: objectUrl,
              startSec: win.start,
              endSec: win.end,
              videoW: meta.w,
              videoH: meta.h,
              qualityId: trimQualitySelect.value,
              signal: exportAbort.signal,
              onProgress: ({ percent, remainingSec }) => {
                trimEncodingBarFill.style.width = `${Math.max(2, percent)}%`;
                trimEncodingEtaText.textContent = (i18n.trimEncodingEta || '{pct}% • ~{sec}s')
                  .replace('{pct}', String(percent))
                  .replace('{sec}', String(remainingSec));
              },
              onRetryLowerQuality: () => {
                trimEncodingStatusText.textContent = i18n.trimEncodingRetryLower || 'Retrying lower quality…';
                trimEncodingBarFill.style.width = '5%';
              },
            });

            cleanupAndClose({
              mediaBlob: exported.blob,
              mediaFilename: `memory.${exported.ext}`,
              posterBlob: posterData.blob,
              posterFilename: `poster.${posterData.ext}`,
              meta: {
                w: exported.w,
                h: exported.h,
                durationMs: exported.durationMs,
                focus: trimFocus,
              },
            });
          } catch (err) {
            isEncoding = false;
            trimPrepareBtn.disabled = false;
            trimQualitySelect.disabled = false;
            trimSetPosterBtn.disabled = false;
            trimProgressBox.hidden = true;
            if (err && err.message === 'ABORTED') {
              showFeedback(i18n.errAborted || 'Canceled.', 'warning');
            } else if (err && err.message === 'VIDEO_OUTPUT_TOO_LARGE') {
              showFeedback(i18n.errVideoOutputTooLarge || 'Video exceeded 12 MB.', 'error');
            } else {
              showFeedback(i18n.errGeneric || 'Video preparation failed.', 'error');
            }
          }
        };

        trimVideo.addEventListener('timeupdate', onTimeUpdate);
        trimVideo.addEventListener('play', onPlayState);
        trimVideo.addEventListener('pause', onPlayState);
        trimPlayBtn.addEventListener('click', onTogglePlay);
        trimVideoWrap.addEventListener('click', onVideoFocusClick);
        trimSetPosterBtn.addEventListener('click', onSetPoster);
        trimQualitySelect.addEventListener('change', onQualityChange);
        trimTimeline.addEventListener('pointerdown', onPointerDownTimeline);
        window.addEventListener('pointermove', onPointerMoveTimeline);
        window.addEventListener('pointerup', onPointerUpTimeline);
        trimStartHandle.addEventListener('keydown', onStartKey);
        trimEndHandle.addEventListener('keydown', onEndKey);
        trimPrepareBtn.addEventListener('click', onPrepare);
        trimCancelBtn.addEventListener('click', onCancel);
        trimCloseBtn.addEventListener('click', onCancel);
        document.addEventListener('keydown', onEsc);

        updateTrimUi();

        // Video yüklendiğinde başlangıç karesinden varsayılan kapak ve 12 karelik film şeridini üret
        trimVideo.addEventListener(
          'loadeddata',
          async () => {
            trimVideo.currentTime = win.start;
            await new Promise((r) => setTimeout(r, 80));
            await captureCurrentPoster();
            try {
              const frames = await proc.extractVideoFilmstrip(objectUrl, totalSec, 12, filmstripAbort.signal);
              if (!filmstripAbort.signal.aborted) {
                trimFilmstrip.innerHTML = '';
                frames.forEach((src) => {
                  const im = document.createElement('img');
                  im.src = src;
                  im.alt = '';
                  im.draggable = false;
                  trimFilmstrip.appendChild(im);
                });
              }
            } catch (_) {}
          },
          { once: true }
        );
      });
    }

    // =========================================================================
    // KUYRUK İŞLEYİCİ (FOTOĞRAF & VİDEO)
    // =========================================================================
    function enqueueFiles(filesLike) {
      const list = Array.from(filesLike || []).filter(Boolean);
      if (!list.length) return;
      fileQueue.push(...list);
      updateQueueBadge();
      if (!processingQueue) {
        processNextFile();
      }
    }

    async function processNextFile() {
      if (processingQueue) return;
      processingQueue = true;

      try {
        while (fileQueue.length > 0) {
          const file = fileQueue.shift();
          updateQueueBadge();

          const cls = proc.classifyInputFile(file);
          if (cls.kind === 'unsupported') {
            if (cls.reason === 'HEIC_UNSUPPORTED') showFeedback(i18n.errHeicUnsupported, 'error');
            else if (cls.reason === 'GIF_UNSUPPORTED') showFeedback(i18n.errGifUnsupported, 'error');
            else if (cls.reason === 'VIDEO_INPUT_TOO_LARGE') showFeedback(i18n.errVideoInputTooLarge, 'error');
            else showFeedback(i18n.errUnsupportedType, 'error');
            continue;
          }

          if (cls.kind === 'image') {
            try {
              const orbital = getOrbital();
              if (orbital) orbital.openIndeterminate(i18n.loaderProcessingImage || 'Processing…');
              const processed = await proc.processImageFile(file);
              await uploadMediaXhr({
                mediaBlob: processed.blob,
                mediaFilename: `memory.${processed.ext}`,
                meta: { w: processed.w, h: processed.h, focus: { x: 0.5, y: 0.5 } },
              });
              showFeedback(i18n.msgAdded || 'Added!', 'success');
            } catch (err) {
              const orbital = getOrbital();
              if (orbital && orbital.getMode() !== 'error') orbital.close();
              showFeedback((err && err.message) || i18n.errGeneric, 'error');
            }
            continue;
          }

          if (cls.kind === 'video') {
            let vMeta;
            try {
              vMeta = await proc.readVideoMetadata(file);
            } catch (_) {
              showFeedback(i18n.errVideoMetadata || i18n.errGeneric, 'error');
              continue;
            }

            const rawAllowed = proc.canUseRawVideo(file, vMeta.duration);
            if (rawAllowed) {
              const choice = await askShortVideoDecision(file, vMeta.duration);
              if (choice === 'cancel') continue;

              if (choice === 'raw') {
                try {
                  const orbital = getOrbital();
                  if (orbital) orbital.openIndeterminate(i18n.loaderExtractingPoster || 'Poster…');
                  const tmpUrl = URL.createObjectURL(file);
                  let poster;
                  try {
                    poster = await proc.extractPosterAtTime(tmpUrl, 0.1);
                  } finally {
                    URL.revokeObjectURL(tmpUrl);
                  }
                  const ext = String(file.name || '').toLowerCase().endsWith('.webm') || file.type === 'video/webm' ? 'webm' : 'mp4';
                  await uploadMediaXhr({
                    mediaBlob: file,
                    mediaFilename: `memory.${ext}`,
                    posterBlob: poster.blob,
                    posterFilename: `poster.${poster.ext}`,
                    meta: {
                      w: vMeta.w,
                      h: vMeta.h,
                      durationMs: Math.round(vMeta.duration * 1000),
                      focus: { x: 0.5, y: 0.5 },
                    },
                  });
                  showFeedback(i18n.msgAdded || 'Added!', 'success');
                } catch (err) {
                  const orbital = getOrbital();
                  if (orbital && orbital.getMode() !== 'error') orbital.close();
                  showFeedback((err && err.message) || i18n.errGeneric, 'error');
                }
                continue;
              }
            }

            // Uzun / >12 MB / MOV / Optimize seçilmiş video -> Kırpma Editörü
            const prepared = await openVideoTrimEditor(file, vMeta);
            if (!prepared) continue;
            try {
              await uploadMediaXhr(prepared);
              showFeedback(i18n.msgAdded || 'Added!', 'success');
            } catch (err) {
              showFeedback((err && err.message) || i18n.errGeneric, 'error');
            }
          }
        }
      } finally {
        processingQueue = false;
        updateQueueBadge();
        if (fileInput) {
          fileInput.value = '';
          if (window.UiFile && typeof window.UiFile.refresh === 'function') {
            window.UiFile.refresh(fileInput);
          }
        }
      }
    }

    if (fileInput) {
      fileInput.addEventListener('change', () => {
        if (fileInput.files && fileInput.files.length > 0) {
          enqueueFiles(fileInput.files);
        }
      });
    }

    // Sayfa genelinde sürükle-bırak (dış dosya sürüklerken)
    let dragDepth = 0;
    const isFileDrag = (ev) =>
      ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes('Files') && !draggedItemId;

    document.addEventListener('dragenter', (ev) => {
      if (!isFileDrag(ev)) return;
      ev.preventDefault();
      dragDepth += 1;
      if (dropOverlay) {
        dropOverlay.hidden = false;
        dropOverlay.setAttribute('aria-hidden', 'false');
      }
    });

    document.addEventListener('dragover', (ev) => {
      if (!isFileDrag(ev)) return;
      ev.preventDefault();
    });

    document.addEventListener('dragleave', (ev) => {
      if (!isFileDrag(ev)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0 && dropOverlay) {
        dropOverlay.hidden = true;
        dropOverlay.setAttribute('aria-hidden', 'true');
      }
    });

    document.addEventListener('drop', (ev) => {
      if (!isFileDrag(ev)) return;
      ev.preventDefault();
      dragDepth = 0;
      if (dropOverlay) {
        dropOverlay.hidden = true;
        dropOverlay.setAttribute('aria-hidden', 'true');
      }
      if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length > 0) {
        enqueueFiles(ev.dataTransfer.files);
      }
    });

    // =========================================================================
    // SIRALAMA (SÜRÜKLE-BIRAK + YÖN DÜĞMELERİ), ODAK & SİLME
    // =========================================================================
    async function saveOrder(orderedIds) {
      try {
        const resp = await fetch('/yonetim/anilar/api/sirala', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrfToken,
            Accept: 'application/json',
          },
          credentials: 'same-origin',
          body: JSON.stringify({ orderedIds }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          showFeedback((data && data.error) || i18n.errGeneric, 'error');
          return;
        }
        applyServerPayload(data);
        showFeedback(i18n.msgReordered || 'Order saved.', 'success');
      } catch (_) {
        showFeedback(i18n.errGeneric || 'Error.', 'error');
      }
    }

    function moveItem(itemId, delta) {
      const items = Array.isArray(adminData.items) ? adminData.items : [];
      const idx = items.findIndex((it) => it.id === itemId);
      const nextIdx = idx + delta;
      if (idx === -1 || nextIdx < 0 || nextIdx >= items.length) return;
      const copy = items.map((it) => it.id);
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      saveOrder(copy);
    }

    async function confirmAndDelete(itemId) {
      const confirmed =
        typeof window.confirmDialog === 'function'
          ? await window.confirmDialog({
              message: i18n.deleteConfirmMessage || 'Delete this memory permanently?',
              confirmText: i18n.deleteConfirmBtn || 'Delete',
              cancelText: i18n.focusCancelBtn || 'Cancel',
              variant: 'danger',
            })
          : true;
      if (!confirmed) return;

      try {
        const resp = await fetch(`/yonetim/anilar/api/oge/${encodeURIComponent(itemId)}`, {
          method: 'DELETE',
          headers: {
            'X-CSRF-Token': csrfToken,
            Accept: 'application/json',
          },
          credentials: 'same-origin',
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          showFeedback((data && data.error) || i18n.errGeneric, 'error');
          return;
        }
        applyServerPayload(data);
        showFeedback(i18n.msgDeleted || 'Deleted.', 'success');
      } catch (_) {
        showFeedback(i18n.errGeneric || 'Error.', 'error');
      }
    }

    // Odak Noktası Modalı
    function applyFocusPreviewPos() {
      const px = Math.round(focusState.x * 100);
      const py = Math.round(focusState.y * 100);
      const pos = `${px}% ${py}%`;
      if (focusCrosshair) {
        focusCrosshair.style.left = `${px}%`;
        focusCrosshair.style.top = `${py}%`;
      }
      if (focusSamplePortrait) focusSamplePortrait.style.objectPosition = pos;
      if (focusSampleStandard) focusSampleStandard.style.objectPosition = pos;
      if (focusSampleWide) focusSampleWide.style.objectPosition = pos;
    }

    function openFocusModal(itemId) {
      const item = (adminData.items || []).find((it) => it.id === itemId);
      if (!item || !focusModal) return;
      const imgSrc = item.type === 'video' ? (item.poster || item.posterUrl || '') : item.src;
      focusState = {
        itemId: item.id,
        x: item.focus && Number.isFinite(Number(item.focus.x)) ? Number(item.focus.x) : 0.5,
        y: item.focus && Number.isFinite(Number(item.focus.y)) ? Number(item.focus.y) : 0.5,
      };
      if (focusSrcImg) focusSrcImg.src = imgSrc;
      if (focusSamplePortrait) focusSamplePortrait.src = imgSrc;
      if (focusSampleStandard) focusSampleStandard.src = imgSrc;
      if (focusSampleWide) focusSampleWide.src = imgSrc;
      applyFocusPreviewPos();
      focusModal.hidden = false;
      document.body.classList.add('is-modal-open');
      if (focusStage) focusStage.focus();
    }

    function closeFocusModal() {
      if (!focusModal) return;
      focusModal.hidden = true;
      document.body.classList.remove('is-modal-open');
      focusState.itemId = null;
    }

    if (focusStage) {
      focusStage.addEventListener('click', (ev) => {
        const rect = focusSrcImg ? focusSrcImg.getBoundingClientRect() : focusStage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        focusState.x = Math.round(Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width)) * 1000) / 1000;
        focusState.y = Math.round(Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height)) * 1000) / 1000;
        applyFocusPreviewPos();
      });
    }

    if (focusSaveBtn) {
      focusSaveBtn.addEventListener('click', async () => {
        if (!focusState.itemId) return;
        try {
          const resp = await fetch(`/yonetim/anilar/api/oge/${encodeURIComponent(focusState.itemId)}/odak`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-CSRF-Token': csrfToken,
              Accept: 'application/json',
            },
            credentials: 'same-origin',
            body: JSON.stringify({ x: focusState.x, y: focusState.y }),
          });
          const data = await resp.json();
          if (!resp.ok || !data.ok) {
            showFeedback((data && data.error) || i18n.errGeneric, 'error');
            return;
          }
          applyServerPayload(data);
          closeFocusModal();
          showFeedback(i18n.msgFocusSaved || 'Saved.', 'success');
        } catch (_) {
          showFeedback(i18n.errGeneric || 'Error.', 'error');
        }
      });
    }

    if (focusCancelBtn) focusCancelBtn.addEventListener('click', closeFocusModal);
    if (focusCloseBtn) focusCloseBtn.addEventListener('click', closeFocusModal);

    // Izgara tıklama & sürükle-bırak delegasyonu
    if (gridEl) {
      gridEl.addEventListener('click', (ev) => {
        const btn = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
        if (!btn) return;
        const action = btn.dataset.action;
        const itemId = btn.dataset.itemId;
        if (!itemId) return;
        if (action === 'move-prev') moveItem(itemId, -1);
        else if (action === 'move-next') moveItem(itemId, 1);
        else if (action === 'focus') openFocusModal(itemId);
        else if (action === 'delete') confirmAndDelete(itemId);
      });

      gridEl.addEventListener('dragstart', (ev) => {
        const card = ev.target && ev.target.closest ? ev.target.closest('.admin-gallery-item') : null;
        if (!card) return;
        draggedItemId = card.dataset.itemId;
        card.classList.add('is-dragging');
        if (ev.dataTransfer) {
          ev.dataTransfer.effectAllowed = 'move';
          ev.dataTransfer.setData('text/plain', draggedItemId);
        }
      });

      gridEl.addEventListener('dragover', (ev) => {
        if (!draggedItemId) return;
        ev.preventDefault();
        const card = ev.target && ev.target.closest ? ev.target.closest('.admin-gallery-item') : null;
        gridEl.querySelectorAll('.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
        if (card && card.dataset.itemId !== draggedItemId) {
          card.classList.add('is-drag-over');
        }
      });

      gridEl.addEventListener('drop', (ev) => {
        if (!draggedItemId) return;
        ev.preventDefault();
        const targetCard = ev.target && ev.target.closest ? ev.target.closest('.admin-gallery-item') : null;
        gridEl.querySelectorAll('.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
        const sourceId = draggedItemId;
        draggedItemId = null;
        if (!targetCard || targetCard.dataset.itemId === sourceId) return;

        const ids = (adminData.items || []).map((it) => it.id);
        const fromIdx = ids.indexOf(sourceId);
        const toIdx = ids.indexOf(targetCard.dataset.itemId);
        if (fromIdx === -1 || toIdx === -1) return;
        ids.splice(fromIdx, 1);
        ids.splice(toIdx, 0, sourceId);
        saveOrder(ids);
      });

      gridEl.addEventListener('dragend', () => {
        draggedItemId = null;
        gridEl.querySelectorAll('.is-dragging, .is-drag-over').forEach((el) => {
          el.classList.remove('is-dragging', 'is-drag-over');
        });
      });
    }

    // =========================================================================
    // HALKA AÇIK GÖRÜNÜM ÖNİZLEME MODALI (Güncel listeyi anasayfa şeridiyle çizer)
    // =========================================================================
    function destroyPreviewBelts() {
      previewInstances.forEach((inst) => {
        if (inst && typeof inst.destroy === 'function') inst.destroy();
      });
      previewInstances = [];
    }

    function buildPreviewBeltDom() {
      destroyPreviewBelts();
      if (!previewMount) return;
      previewMount.innerHTML = '';

      if (!publicItems.length) {
        const p = document.createElement('p');
        p.className = 'gallery-preview-empty';
        p.textContent = i18n.previewModalEmpty || 'No items yet.';
        previewMount.appendChild(p);
        return;
      }

      const mb = window.MemoriesBelt;
      const plan =
        mb && typeof mb.planRowDistribution === 'function'
          ? mb.planRowDistribution(publicItems.length, beltConfig)
          : { mode: 'single_belt' };
      const gapPx = Number(beltConfig.gapPx) || 16;
      const minA = Number(beltConfig.minAspectRatio) || 0.62;
      const maxA = Number(beltConfig.maxAspectRatio) || 1.8;

      const calcAspect = (it) => {
        const raw = it.w && it.h ? it.w / it.h : 1.333;
        return Math.round(Math.min(maxA, Math.max(minA, raw)) * 1000) / 1000;
      };
      const calcFocus = (it) => {
        const fx = it.focus && Number.isFinite(Number(it.focus.x)) ? Math.round(Number(it.focus.x) * 100) : 50;
        const fy = it.focus && Number.isFinite(Number(it.focus.y)) ? Math.round(Number(it.focus.y) * 100) : 50;
        return `${fx}% ${fy}%`;
      };

      const section = document.createElement('section');
      section.className = 'home-memories-section is-preview-mode';
      section.setAttribute('data-memories-root', 'true');
      section.setAttribute('data-item-count', String(publicItems.length));

      const script = document.createElement('script');
      script.type = 'application/json';
      script.setAttribute('data-memories-bootstrap', 'true');
      script.textContent = JSON.stringify({
        items: publicItems,
        config: beltConfig,
        i18n: {
          pauseAria: i18n.memoriesPauseAria,
          playAria: i18n.memoriesPlayAria,
          lightboxCloseAria: i18n.memoriesLbCloseAria,
          lightboxPrevAria: i18n.memoriesLbPrevAria,
          lightboxNextAria: i18n.memoriesLbNextAria,
          lightboxUnmuteAria: i18n.memoriesLbUnmuteAria,
          lightboxMuteAria: i18n.memoriesLbMuteAria,
        },
      });
      section.appendChild(script);

      const h2 = document.createElement('h2');
      h2.className = 'memories-heading';
      h2.textContent = i18n.memoriesHeading || 'Memories';
      section.appendChild(h2);

      const stage = document.createElement('div');
      stage.className = 'memories-stage';

      const createCard = (it, globalIdx, isClone, withGap) => {
        const card = document.createElement('div');
        card.className = 'memories-card';
        card.setAttribute('role', 'img');
        card.tabIndex = isClone ? -1 : 0;
        if (isClone) {
          card.setAttribute('aria-hidden', 'true');
          card.setAttribute('data-clone', 'true');
        }
        card.dataset.memoryIndex = String(globalIdx);
        card.dataset.memoryType = it.type;
        card.style.setProperty('--card-aspect', String(calcAspect(it)));
        if (withGap) card.style.marginRight = `${gapPx}px`;

        if (it.type === 'video') {
          const v = document.createElement('video');
          v.className = 'memories-media';
          v.muted = true;
          v.defaultMuted = true;
          v.playsInline = true;
          v.disablePictureInPicture = true;
          v.disableRemotePlayback = true;
          v.preload = 'none';
          v.poster = it.poster || '';
          v.dataset.src = it.src;
          v.style.objectPosition = calcFocus(it);
          card.appendChild(v);
        } else {
          const im = document.createElement('img');
          im.className = 'memories-media';
          im.src = it.type === 'video' ? (it.poster || '') : it.src;
          im.alt = '';
          im.loading = 'lazy';
          im.decoding = 'async';
          im.draggable = false;
          im.style.objectPosition = calcFocus(it);
          card.appendChild(im);
        }
        return card;
      };

      const indexed = publicItems.map((item, idx) => ({ item, globalIdx: idx }));

      if (plan.mode === 'static') {
        const row = document.createElement('div');
        row.className = 'memories-static-row';
        indexed.forEach((e) => row.appendChild(createCard(e.item, e.globalIdx, false, false)));
        stage.appendChild(row);
      } else {
        const isDual = plan.mode === 'dual_belt';
        const stack = document.createElement('div');
        stack.className = `memories-belts-stack${isDual ? ' has-two-rows' : ''}`;

        const buildRow = (srcList, direction, extraClass) => {
          const shell = document.createElement('div');
          shell.className = `memories-belt-shell ${extraClass}`.trim();
          shell.setAttribute('data-memories-belt', 'true');
          shell.setAttribute('data-direction', direction);
          shell.setAttribute('data-speed', 'normal');
          shell.setAttribute('data-gap', String(gapPx));

          const vp = document.createElement('div');
          vp.className = 'memories-belt-viewport';
          vp.tabIndex = 0;

          const track = document.createElement('div');
          track.className = 'memories-belt-track';

          const primary = [];
          while (primary.length < Math.max(srcList.length, 6)) {
            srcList.forEach((e) => {
              primary.push({ item: e.item, globalIdx: e.globalIdx, isRepeat: primary.length >= srcList.length });
            });
          }
          primary.forEach((e) => track.appendChild(createCard(e.item, e.globalIdx, e.isRepeat, true)));
          primary.forEach((e) => track.appendChild(createCard(e.item, e.globalIdx, true, true)));

          vp.appendChild(track);
          shell.appendChild(vp);
          return shell;
        };

        if (isDual) {
          const top = indexed.filter((_, i) => i % 2 === 0);
          const bot = indexed.filter((_, i) => i % 2 === 1);
          stack.appendChild(buildRow(top, 'left', 'memories-row--desktop-top'));
          stack.appendChild(buildRow(bot, 'right', 'memories-row--desktop-bottom'));
          stack.appendChild(buildRow(indexed, 'left', 'memories-row--mobile-all'));
        } else {
          stack.appendChild(buildRow(indexed, 'left', ''));
        }
        stage.appendChild(stack);
      }

      section.appendChild(stage);

      const note = document.createElement('p');
      note.className = 'memories-removal-note';
      const link = document.createElement('a');
      link.className = 'memories-removal-link';
      link.href = i18n.memoriesRemovalHref || '/yasal/kvkk-basvuru';
      link.textContent = i18n.memoriesRemovalNotice || '';
      note.appendChild(link);
      section.appendChild(note);

      previewMount.appendChild(section);
      if (mb && typeof mb.initSection === 'function') {
        const inst = mb.initSection(section);
        if (inst) previewInstances.push(inst);
      }
    }

    function openPreviewModal() {
      if (!previewModal) return;
      previewModal.hidden = false;
      document.body.classList.add('is-modal-open');
      requestAnimationFrame(() => {
        buildPreviewBeltDom();
      });
    }

    function closePreviewModal() {
      if (!previewModal) return;
      destroyPreviewBelts();
      previewModal.hidden = true;
      document.body.classList.remove('is-modal-open');
    }

    if (openPreviewBtn) openPreviewBtn.addEventListener('click', openPreviewModal);
    if (previewCloseBtn) previewCloseBtn.addEventListener('click', closePreviewModal);
    if (previewFooterCloseBtn) previewFooterCloseBtn.addEventListener('click', closePreviewModal);

    // Kapatma kısayolları (odak ve önizleme modalları)
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      if (focusModal && !focusModal.hidden) closeFocusModal();
      else if (previewModal && !previewModal.hidden) closePreviewModal();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdminGallery);
  } else {
    initAdminGallery();
  }
})();
