/**
 * ==============================================================================
 * 🌟 NEXUS UI BAĞIMSIZ VANİLLA JS BİLEŞENLERİ (REACT / TAILWIND / CDN YOK)
 * ==============================================================================
 * 1) FloatingDock : Giriş sonrası sol menü için yaylı macOS dock + mobil kademeli giriş
 * 2) OrbitalLoader: Uyarı Formunda yalnızca kanıt dosyası seçiliyken gerçek % yükleme halkası
 *
 * Tüm renkler yalnızca public/css/theme.css içindeki mor tema değişkenlerinden okunur.
 * ==============================================================================
 */
(function (global) {
  'use strict';

  const reducedMotionQuery =
    typeof global.matchMedia === 'function'
      ? global.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  function prefersReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function hasFinePointer() {
    if (typeof global.matchMedia !== 'function') return true;
    return global.matchMedia('(hover: hover) and (pointer: fine)').matches;
  }

  function parseJsonAttr(el, attrName, fallback = {}) {
    if (!el) return fallback;
    const raw = el.getAttribute(attrName);
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  // ============================================================================
  // YARDIMCI 1: KÜÇÜK YAYLANMA (SPRING) FİZİK MOTORU (Vanilla JS)
  // ============================================================================
  function createSpring(initialValue = 0, options = {}) {
    return {
      value: initialValue,
      target: initialValue,
      velocity: 0,
      stiffness: Number.isFinite(options.stiffness) ? options.stiffness : 340,
      damping: Number.isFinite(options.damping) ? options.damping : 24,
      mass: Number.isFinite(options.mass) ? options.mass : 0.85,
    };
  }

  function stepSpring(spring, dt) {
    // 50ms gibi düşük FPS / çerçeve atlamasında yay patlamasını önlemek için alt adımlama (<= 8ms)
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const subSteps = Math.max(1, Math.ceil(safeDt / 0.008));
    const h = safeDt / subSteps;

    for (let i = 0; i < subSteps; i += 1) {
      const displacement = spring.value - spring.target;
      const force = -spring.stiffness * displacement - spring.damping * spring.velocity;
      const acceleration = force / spring.mass;
      spring.velocity += acceleration * h;
      spring.value += spring.velocity * h;
    }

    const settled =
      Math.abs(spring.velocity) < 0.002 && Math.abs(spring.target - spring.value) < 0.002;
    if (settled) {
      spring.value = spring.target;
      spring.velocity = 0;
    }
    return !settled;
  }

  function animateSpring({
    from = 0,
    to = 1,
    stiffness = 340,
    damping = 24,
    mass = 0.85,
    onUpdate = null,
    onComplete = null,
  } = {}) {
    if (prefersReducedMotion() || typeof global.requestAnimationFrame !== 'function') {
      if (typeof onUpdate === 'function') onUpdate(to);
      if (typeof onComplete === 'function') onComplete();
      return { cancel: () => {} };
    }
    const spring = createSpring(from, { stiffness, damping, mass });
    spring.target = to;
    let rafId = null;
    let lastTs = performance.now();
    let cancelled = false;

    function tick(now) {
      if (cancelled) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const moving = stepSpring(spring, dt);
      if (typeof onUpdate === 'function') onUpdate(spring.value);
      if (moving) {
        rafId = global.requestAnimationFrame(tick);
      } else {
        rafId = null;
        if (typeof onComplete === 'function') onComplete();
      }
    }

    rafId = global.requestAnimationFrame(tick);
    return {
      cancel() {
        cancelled = true;
        if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
          global.cancelAnimationFrame(rafId);
          rafId = null;
        }
      },
    };
  }

  // Diğer bileşenlerin (örn. Feedback Pill, Sohbet, Nebula Profil Kartı) yeniden kullanabilmesi için dışa aktar
  global.NexusSpring = {
    create: createSpring,
    step: stepSpring,
    animate: animateSpring,
  };

  // ============================================================================
  // 4) FLOATING DOCK: SOL MENÜ ANİMASYONU (macOS Dock + Mobil Çekmece Yaylanma)
  // ============================================================================
  function initSidebarFloatingDock() {
    const appSidebar = document.getElementById('appSidebar');
    const sidebarNav = document.getElementById('sidebarNav');
    const dockDot = document.getElementById('sidebarDockDot');
    const dockTooltip = document.getElementById('sidebarDockTooltip');

    if (!appSidebar || !sidebarNav) return;

    const links = Array.from(sidebarNav.querySelectorAll('.sidebar-link'));
    if (!links.length) return;

    const rawCfg = parseJsonAttr(appSidebar, 'data-dock-config', {});
    const cfg = Object.assign(
      {
        distance: 112,
        magnification: 1.45,
        neighborShiftPx: 9,
        expandedIconScale: 1.24,
        expandedRowShiftPx: 6,
        spring: { stiffness: 340, damping: 24, mass: 0.85 },
        mobileStaggerMs: 42,
      },
      rawCfg
    );
    const springOpts = cfg.spring || { stiffness: 340, damping: 24, mass: 0.85 };

    appSidebar.classList.add('dock-ready');

    const items = links.map((link) => ({
      link,
      icon: link.querySelector('.sidebar-link-icon'),
      scale: createSpring(1, springOpts),
      shiftY: createSpring(0, springOpts),
      rowShiftX: createSpring(0, springOpts),
      bounceY: createSpring(0, { stiffness: 420, damping: 18, mass: 0.75 }),
      mobileX: createSpring(0, { stiffness: 300, damping: 24, mass: 0.9 }),
      mobileOpacity: createSpring(1, { stiffness: 300, damping: 24, mass: 0.9 }),
    }));

    const dotYSpring = createSpring(0, { stiffness: 360, damping: 26, mass: 0.8 });
    let pointerClientY = null;
    let focusedItem = null;
    let dockRafId = null;
    let lastDockTs = 0;
    let mobileSequenceTimers = [];

    function isCollapsedDesktop() {
      return (
        global.innerWidth >= 1024 &&
        document.documentElement.getAttribute('data-sidebar') === 'collapsed'
      );
    }

    function isExpandedDesktop() {
      return (
        global.innerWidth >= 1024 &&
        document.documentElement.getAttribute('data-sidebar') !== 'collapsed'
      );
    }

    function computeDotTargetY(linkEl) {
      if (!linkEl || !dockDot) return null;
      const navRect = sidebarNav.getBoundingClientRect();
      const linkRect = linkEl.getBoundingClientRect();
      if (!linkRect.height) return null;
      const dotH = dockDot.offsetHeight || 18;
      if (isCollapsedDesktop()) {
        // Daraltılmış dock'ta nokta aktif ikonun altına konumlanır
        return linkRect.bottom - navRect.top + sidebarNav.scrollTop - dotH - 2;
      }
      return linkRect.top - navRect.top + sidebarNav.scrollTop + (linkRect.height - dotH) / 2;
    }

    function showTooltipFor(item) {
      if (!dockTooltip || !isCollapsedDesktop()) return;
      const label = item.link.getAttribute('data-tooltip');
      if (!label) return;
      const sidebarRect = appSidebar.getBoundingClientRect();
      const linkRect = item.link.getBoundingClientRect();
      dockTooltip.textContent = label;
      dockTooltip.style.left = `${Math.round(sidebarRect.right + 12)}px`;
      dockTooltip.style.top = `${Math.round(linkRect.top + linkRect.height / 2)}px`;
      dockTooltip.classList.add('is-visible');
      dockTooltip.setAttribute('aria-hidden', 'false');
    }

    function hideTooltip() {
      if (!dockTooltip) return;
      dockTooltip.classList.remove('is-visible');
      dockTooltip.setAttribute('aria-hidden', 'true');
    }

    function updateDockTargets() {
      const reduced = prefersReducedMotion();
      const fine = hasFinePointer();

      // Masaüstü olmayan veya hover desteklemeyen dokunmatik cihazlarda büyütme YOK
      if (reduced || !fine || global.innerWidth < 1024) {
        items.forEach((it) => {
          it.scale.target = 1;
          it.shiftY.target = 0;
          it.rowShiftX.target = 0;
        });
        return;
      }

      let activeY = pointerClientY;
      if (activeY === null && focusedItem) {
        const rect = focusedItem.link.getBoundingClientRect();
        activeY = rect.top + rect.height / 2;
      }

      if (activeY === null) {
        items.forEach((it) => {
          it.scale.target = 1;
          it.shiftY.target = 0;
          it.rowShiftX.target = 0;
        });
        return;
      }

      const collapsed = isCollapsedDesktop();
      const radius = cfg.distance || 112;

      items.forEach((it) => {
        const rect = it.link.getBoundingClientRect();
        const centerY = rect.top + rect.height / 2;
        const delta = centerY - activeY;
        const absDist = Math.abs(delta);

        let influence = 0;
        if (absDist < radius) {
          influence = Math.pow(0.5 * (1 + Math.cos((Math.PI * absDist) / radius)), 1.35);
        }

        if (collapsed) {
          it.scale.target = 1 + (cfg.magnification - 1) * influence;
          // Yakındaki komşuları yukarı/aşağı yaylanarak iter
          const pushFactor =
            absDist > 4 && absDist < radius
              ? (delta > 0 ? 1 : -1) * Math.sin((absDist / radius) * Math.PI)
              : 0;
          it.shiftY.target = pushFactor * (cfg.neighborShiftPx || 9);
          it.rowShiftX.target = 0;
        } else if (isExpandedDesktop()) {
          // Açık menüde (260px): yazılar sabit/okunur; sadece ikon büyür, satır hafif sağa kayar
          it.scale.target = 1 + (cfg.expandedIconScale - 1) * influence;
          it.shiftY.target = 0;
          it.rowShiftX.target = (cfg.expandedRowShiftPx || 6) * influence;
        }
      });
    }

    function applyItemStyles(it) {
      const finalX = it.rowShiftX.value + it.mobileX.value;
      it.link.style.setProperty('--dock-row-shift-x', `${finalX.toFixed(2)}px`);
      it.link.style.setProperty('--dock-shift-y', `${it.shiftY.value.toFixed(2)}px`);
      it.link.style.setProperty('--dock-mobile-opacity', `${clamp(it.mobileOpacity.value, 0, 1).toFixed(3)}`);

      if (it.icon) {
        it.icon.style.setProperty('--dock-scale', `${it.scale.value.toFixed(3)}`);
        it.icon.style.setProperty('--dock-bounce-y', `${it.bounceY.value.toFixed(2)}px`);
      }
    }

    function dockTick(ts) {
      if (!lastDockTs) lastDockTs = ts;
      const dt = clamp((ts - lastDockTs) / 1000, 0.001, 0.032);
      lastDockTs = ts;

      let anyMoving = false;

      if (dockDot && dockDot.classList.contains('is-moving')) {
        if (stepSpring(dotYSpring, dt)) anyMoving = true;
        dockDot.style.setProperty('--dock-dot-y', `${dotYSpring.value.toFixed(2)}px`);
      }

      for (const it of items) {
        const s1 = stepSpring(it.scale, dt);
        const s2 = stepSpring(it.shiftY, dt);
        const s3 = stepSpring(it.rowShiftX, dt);
        const s4 = stepSpring(it.bounceY, dt);
        const s5 = stepSpring(it.mobileX, dt);
        const s6 = stepSpring(it.mobileOpacity, dt);
        applyItemStyles(it);
        if (s1 || s2 || s3 || s4 || s5 || s6) {
          anyMoving = true;
        }
      }

      if (anyMoving) {
        dockRafId = global.requestAnimationFrame(dockTick);
      } else {
        dockRafId = null;
        lastDockTs = 0;
      }
    }

    function ensureDockRunning() {
      if (dockRafId === null) {
        lastDockTs = 0;
        dockRafId = global.requestAnimationFrame(dockTick);
      }
    }

    // Aktif sayfa noktasını konumlandır (sayfalar arası kayma hissi)
    const activeLink = sidebarNav.querySelector('.sidebar-link.active');
    if (activeLink && dockDot) {
      const targetY = computeDotTargetY(activeLink);
      if (targetY !== null) {
        let startY = targetY;
        try {
          const prevRaw = global.sessionStorage.getItem('piyade_dock_last_y');
          if (prevRaw !== null && !prefersReducedMotion()) {
            const parsedPrev = parseFloat(prevRaw);
            if (Number.isFinite(parsedPrev)) startY = parsedPrev;
          }
          global.sessionStorage.setItem('piyade_dock_last_y', String(targetY));
        } catch (_) {}

        dotYSpring.value = prefersReducedMotion() ? targetY : startY;
        dotYSpring.target = targetY;
        dockDot.classList.add('is-moving');
        dockDot.style.setProperty('--dock-dot-y', `${dotYSpring.value.toFixed(2)}px`);
        if (Math.abs(dotYSpring.target - dotYSpring.value) > 0.5) {
          ensureDockRunning();
        }
      }
    }

    // Masaüstü fare hareketleri
    sidebarNav.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || global.innerWidth < 1024) return;
      pointerClientY = e.clientY;
      updateDockTargets();
      ensureDockRunning();
    });

    sidebarNav.addEventListener('pointerleave', () => {
      pointerClientY = null;
      updateDockTargets();
      ensureDockRunning();
      if (!focusedItem) hideTooltip();
    });

    // Öğe olayları (Tooltip + Klavye Focus + Tıklamada Zıplama)
    items.forEach((it) => {
      it.link.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse' && isCollapsedDesktop()) {
          showTooltipFor(it);
        }
      });

      it.link.addEventListener('pointerleave', () => {
        if (focusedItem !== it) {
          hideTooltip();
        }
      });

      it.link.addEventListener('focusin', () => {
        focusedItem = it;
        updateDockTargets();
        ensureDockRunning();
        if (isCollapsedDesktop()) {
          showTooltipFor(it);
        }
      });

      it.link.addEventListener('focusout', () => {
        if (focusedItem === it) focusedItem = null;
        updateDockTargets();
        ensureDockRunning();
        hideTooltip();
      });

      it.link.addEventListener('click', () => {
        // Tıklamada zıplama (masaüstü ve dokunmatik) + çalışan nokta hedefi kaydet
        if (!prefersReducedMotion() && it.icon) {
          it.bounceY.velocity = -255;
          it.icon.classList.add('is-bouncing');
          global.setTimeout(() => {
            if (it.icon) it.icon.classList.remove('is-bouncing');
          }, 340);
          ensureDockRunning();
        }

        const nextDotY = computeDotTargetY(it.link);
        if (nextDotY !== null && dockDot) {
          dotYSpring.target = nextDotY;
          dockDot.classList.add('is-moving');
          try {
            global.sessionStorage.setItem('piyade_dock_last_y', String(nextDotY));
          } catch (_) {}
          ensureDockRunning();
        }
      });
    });

    // Mobil/Tablet Çekmece (<1024px) Açılınca Kademeli Yaylı Giriş
    function clearMobileTimers() {
      mobileSequenceTimers.forEach((t) => global.clearTimeout(t));
      mobileSequenceTimers = [];
    }

    function runMobileStaggerEntrance() {
      clearMobileTimers();
      if (prefersReducedMotion() || global.innerWidth >= 1024) {
        items.forEach((it) => {
          it.mobileX.value = 0;
          it.mobileX.target = 0;
          it.mobileOpacity.value = 1;
          it.mobileOpacity.target = 1;
          applyItemStyles(it);
        });
        return;
      }

      items.forEach((it, idx) => {
        it.link.classList.add('is-dock-entering');
        it.mobileX.value = -24;
        it.mobileX.target = -24;
        it.mobileX.velocity = 0;
        it.mobileOpacity.value = 0;
        it.mobileOpacity.target = 0;
        it.mobileOpacity.velocity = 0;
        applyItemStyles(it);

        const timer = global.setTimeout(() => {
          it.mobileX.target = 0;
          it.mobileOpacity.target = 1;
          ensureDockRunning();
        }, idx * (cfg.mobileStaggerMs || 42));
        mobileSequenceTimers.push(timer);
      });
    }

    // data-mobile-sidebar veya data-sidebar değişimlerini izle
    const attrObserver = new global.MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.attributeName === 'data-mobile-sidebar') {
          const mobileOpen = document.documentElement.getAttribute('data-mobile-sidebar') === 'open';
          if (mobileOpen) {
            runMobileStaggerEntrance();
          } else {
            clearMobileTimers();
          }
        }
        if (m.attributeName === 'data-sidebar') {
          hideTooltip();
          updateDockTargets();
          if (activeLink && dockDot) {
            const newDotY = computeDotTargetY(activeLink);
            if (newDotY !== null) {
              dotYSpring.target = newDotY;
            }
          }
          ensureDockRunning();
        }
      }
    });

    attrObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-mobile-sidebar', 'data-sidebar'],
    });
  }

  // ============================================================================
  // 5) ORBITAL LOADER: ORTAK TAM EKRAN KATMANI (admin-warn & kayit)
  // ============================================================================
  function createOrbitalOverlayController(overlay) {
    if (!overlay) return null;

    const progressArc = document.getElementById('orbitalProgressArc');
    const cometArc = document.getElementById('orbitalCometArc');
    const cometHead = document.getElementById('orbitalCometHead');
    const statusText = document.getElementById('orbitalStatusText');
    const subText = document.getElementById('orbitalSubText');
    const closeBtn = document.getElementById('orbitalCloseBtn');

    const CIRCUMFERENCE = 2 * Math.PI * 52; // 326.7256
    const CX = 70;
    const CY = 70;
    const RADIUS = 52;

    let cometPhase = 0;
    let cometHeadDeg = 0;
    let cometRafId = null;
    let lastCometTs = 0;
    let mode = 'idle'; // 'uploading' | 'forwarding' | 'success' | 'error' | 'idle'
    let uploadPercent = 0;

    function updateCometGeometry(headDeg, tailDeg) {
      if (!cometArc || !cometHead) return;
      const headRad = ((headDeg - 90) * Math.PI) / 180;
      const tailRad = ((headDeg - tailDeg - 90) * Math.PI) / 180;

      const hx = CX + RADIUS * Math.cos(headRad);
      const hy = CY + RADIUS * Math.sin(headRad);
      const tx = CX + RADIUS * Math.cos(tailRad);
      const ty = CY + RADIUS * Math.sin(tailRad);
      const largeArc = tailDeg > 180 ? 1 : 0;

      cometArc.setAttribute(
        'd',
        `M ${tx.toFixed(2)} ${ty.toFixed(2)} A ${RADIUS} ${RADIUS} 0 ${largeArc} 1 ${hx.toFixed(2)} ${hy.toFixed(2)}`
      );
      cometHead.setAttribute('cx', hx.toFixed(2));
      cometHead.setAttribute('cy', hy.toFixed(2));
    }

    function setDeterminateProgress(pct) {
      uploadPercent = clamp(pct, 0, 100);
      if (progressArc) {
        const offset = CIRCUMFERENCE * (1 - uploadPercent / 100);
        progressArc.style.strokeDashoffset = `${offset.toFixed(2)}`;
      }
      if (subText && mode === 'uploading') {
        subText.textContent = `${Math.round(uploadPercent)}%`;
      }
    }

    function cometTick(ts) {
      if (mode !== 'uploading' && mode !== 'forwarding') {
        cometRafId = null;
        return;
      }

      if (prefersReducedMotion()) {
        updateCometGeometry(90, 45);
        cometRafId = null;
        return;
      }

      if (!lastCometTs) lastCometTs = ts;
      const dt = clamp((ts - lastCometTs) / 1000, 0.001, 0.04);
      lastCometTs = ts;

      cometPhase += dt * 3.4;

      if (mode === 'forwarding') {
        const speedDegPerSec = 260 + 230 * Math.sin(cometPhase);
        cometHeadDeg = (cometHeadDeg + speedDegPerSec * dt) % 360;
        const tailDeg = 28 + 92 * Math.pow(0.5 + 0.5 * Math.sin(cometPhase - 0.55), 1.35);
        updateCometGeometry(cometHeadDeg, tailDeg);
      } else {
        const progDeg = (uploadPercent / 100) * 360;
        const whip = 0.5 + 0.5 * Math.sin(cometPhase * 1.4);
        const tailDeg = Math.min(progDeg + 28, 34 + 62 * whip);
        const headDeg = Math.max(progDeg, cometHeadDeg);
        cometHeadDeg = (cometHeadDeg + (300 + 180 * whip) * dt) % 360;
        updateCometGeometry(uploadPercent > 2 ? progDeg : headDeg, tailDeg);
      }

      cometRafId = global.requestAnimationFrame(cometTick);
    }

    function stopCometLoop() {
      if (cometRafId !== null) {
        global.cancelAnimationFrame(cometRafId);
        cometRafId = null;
      }
      lastCometTs = 0;
    }

    function openOverlay(initialMode, titleMsg, subMsg) {
      mode = initialMode;
      if (document.body) document.body.classList.add('is-orbital-open');
      overlay.classList.remove('is-success', 'is-error', 'is-indeterminate');
      if (initialMode === 'forwarding') {
        overlay.classList.add('is-indeterminate');
      }
      overlay.hidden = false;
      if (closeBtn) closeBtn.hidden = true;
      if (statusText) statusText.textContent = titleMsg || '';
      if (initialMode === 'uploading') {
        setDeterminateProgress(0);
      } else {
        setDeterminateProgress(100);
        if (subText) subText.textContent = subMsg || '';
      }
      cometPhase = 0;
      cometHeadDeg = 0;

      global.requestAnimationFrame(() => {
        overlay.classList.add('is-open');
      });

      if (!prefersReducedMotion()) {
        lastCometTs = 0;
        cometRafId = global.requestAnimationFrame(cometTick);
      } else {
        updateCometGeometry(90, 45);
      }
    }

    function close() {
      mode = 'idle';
      stopCometLoop();
      if (document.body) document.body.classList.remove('is-orbital-open');
      overlay.classList.remove('is-open', 'is-success', 'is-error', 'is-indeterminate');
      overlay.hidden = true;
    }

    return {
      openUploading(titleMsg) {
        openOverlay('uploading', titleMsg, '0%');
      },
      openIndeterminate(titleMsg, subMsg = '') {
        openOverlay('forwarding', titleMsg, subMsg);
      },
      setProgress(pct) {
        setDeterminateProgress(pct);
      },
      switchToForwarding(titleMsg) {
        mode = 'forwarding';
        setDeterminateProgress(100);
        overlay.classList.add('is-indeterminate');
        if (statusText && titleMsg) statusText.textContent = titleMsg;
        if (subText) subText.textContent = '';
      },
      switchToSuccess(titleMsg) {
        mode = 'success';
        stopCometLoop();
        overlay.classList.remove('is-indeterminate', 'is-error');
        overlay.classList.add('is-success');
        if (statusText && titleMsg) statusText.textContent = titleMsg;
        if (subText) subText.textContent = '100%';
      },
      switchToError(titleMsg, errMsg) {
        mode = 'error';
        stopCometLoop();
        overlay.classList.remove('is-indeterminate', 'is-success');
        overlay.classList.add('is-error');
        if (statusText && titleMsg) statusText.textContent = titleMsg;
        if (subText) subText.textContent = errMsg || '';
        if (closeBtn) {
          closeBtn.hidden = false;
          global.setTimeout(() => closeBtn.focus(), 60);
        }
      },
      getMode() {
        return mode;
      },
      close,
      closeBtn,
    };
  }

  function initAdminWarnOrbitalLoader() {
    const overlay = document.getElementById('orbitalLoaderOverlay');
    if (!overlay) return;

    const controller = createOrbitalOverlayController(overlay);
    global.NexusOrbitalOverlay = controller;

    if (controller.closeBtn) {
      controller.closeBtn.addEventListener('click', () => {
        if (controller.getMode() === 'error') {
          controller.close();
        }
      });
    }

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay && controller.getMode() === 'error') {
        controller.close();
      }
    });

    global.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && controller.getMode() === 'error') {
        controller.close();
      }
    });

    const forms = Array.from(document.querySelectorAll('form[data-orbital-loader="true"]'));
    if (forms.length === 0) {
      const fallback = document.getElementById('adminWarnForm');
      if (fallback) forms.push(fallback);
    }
    if (forms.length === 0) return;

    global.NexusOrbitalUploadReady = true;

    forms.forEach((form) => {
      const errorBanner = document.getElementById(
        form.getAttribute('data-error-banner-id') || 'adminWarnErrorBanner'
      );
      const errorBannerText = document.getElementById(
        form.getAttribute('data-error-text-id') || 'adminWarnErrorText'
      );

      const cfg = Object.assign(
        {
          enableSound: false,
          requestTimeoutMs: 45000,
          successRedirectDelayMs: 750,
        },
        parseJsonAttr(form, 'data-loader-config', {})
      );

      const i18n = parseJsonAttr(form, 'data-loader-i18n', {
        uploading: 'Kanıt yükleniyor…',
        forwarding: "Kanıt Discord'a iletiliyor…",
        success: 'Kanıt ve uyarı başarıyla iletildi!',
        errorTitle: 'Kanıt İletilemedi',
        timeoutError: 'İşlem zaman aşımına uğradı. Lütfen tekrar deneyin.',
        networkError: 'Ağ hatası oluştu. Lütfen tekrar deneyin.',
        closeBtn: 'Kapat ve Düzenle',
      });

      async function refreshIdempotencyKeyIfNeeded(providedKey) {
        let nextKey = providedKey;
        if (!nextKey) {
          try {
            const resp = await fetch('/yonetim/api/idempotency-key', {
              headers: { Accept: 'application/json' },
            });
            if (resp.ok) {
              const payload = await resp.json();
              nextKey = payload && payload.idempotencyKey;
            }
          } catch (_) {}
        }

        if (nextKey) {
          const keyInput = form.querySelector('input[name="_idempotencyKey"]');
          if (keyInput) keyInput.value = nextKey;
          try {
            const url = new URL(form.action, global.location.origin);
            url.searchParams.set('_idempotencyKey', nextKey);
            form.action = `${url.pathname}${url.search}`;
          } catch (_) {}
        }
      }

      function unlockForm() {
        form.dataset.submitted = 'false';
        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.style.opacity = '1';
          submitBtn.style.cursor = 'pointer';
          if (submitBtn.dataset.originalHtml) {
            submitBtn.innerHTML = submitBtn.dataset.originalHtml;
          }
        }
      }

      function handleUploadError(errMsg, maybeFreshKey) {
        controller.switchToError(i18n.errorTitle || 'Kanıt İletilemedi', errMsg);

        if (errorBanner && errorBannerText) {
          errorBannerText.textContent = errMsg;
          errorBanner.hidden = false;
        }

        unlockForm();
        refreshIdempotencyKeyIfNeeded(maybeFreshKey);
      }

      form.addEventListener('submit', (e) => {
        if (e.defaultPrevented) {
          return;
        }
        const fileInputs = Array.from(form.querySelectorAll('input[type="file"]'));
        const hasFile = fileInputs.some((inp) => inp && inp.files && inp.files.length > 0);
        if (!hasFile) {
          return;
        }

        e.preventDefault();
        e.stopImmediatePropagation();

        if (form.dataset.submitted === 'true') {
          return;
        }

        const confirmMsg = form.getAttribute('data-confirm');
        if (confirmMsg && form.dataset.confirmApproved !== 'true') {
          const isDanger = Boolean(form.querySelector('.btn-danger[type="submit"]'));
          const variant = form.getAttribute('data-confirm-variant') || (isDanger ? 'danger' : 'default');
          if (typeof global.confirmDialog === 'function') {
            global.confirmDialog({ message: confirmMsg, variant }).then((accepted) => {
              if (!accepted) return;
              form.dataset.confirmApproved = 'true';
              if (typeof form.requestSubmit === 'function') {
                form.requestSubmit();
              } else {
                form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
              }
            });
          }
          return;
        }
        form.dataset.confirmApproved = 'false';

        form.dataset.submitted = 'true';
        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) {
          if (!submitBtn.dataset.originalHtml) {
            submitBtn.dataset.originalHtml = submitBtn.innerHTML;
          }
          submitBtn.disabled = true;
          submitBtn.style.opacity = '0.65';
          submitBtn.style.cursor = 'not-allowed';
          const submittingText = submitBtn.getAttribute('data-submitting-text');
          if (submittingText) submitBtn.textContent = submittingText;
        }

        if (errorBanner) errorBanner.hidden = true;

        controller.openUploading(i18n.uploading || 'Kanıt yükleniyor…');

        const formData = new FormData(form);
        const csrfInput = form.querySelector('input[name="_csrf"]');
        const csrfVal = csrfInput ? csrfInput.value : '';

        const xhr = new XMLHttpRequest();
        xhr.open('POST', form.action, true);
        xhr.timeout = cfg.requestTimeoutMs || 45000;
        xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
        xhr.setRequestHeader('Accept', 'application/json');
        if (csrfVal) {
          xhr.setRequestHeader('X-CSRF-Token', csrfVal);
        }

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            controller.setProgress((ev.loaded / ev.total) * 100);
          }
        };

        xhr.upload.onload = () => {
          controller.switchToForwarding(i18n.forwarding || "Kanıt Discord'a iletiliyor…");
        };

        xhr.onload = () => {
          let data = null;
          try {
            data = JSON.parse(xhr.responseText || '{}');
          } catch (_) {
            data = null;
          }

          if (xhr.status >= 200 && xhr.status < 300 && data && data.ok) {
            controller.switchToSuccess(i18n.success || 'Kanıt ve uyarı başarıyla iletildi!');
            const waitMs = prefersReducedMotion() ? 220 : cfg.successRedirectDelayMs || 750;
            global.setTimeout(() => {
              global.location.assign(
                data.redirectUrl || form.getAttribute('data-default-redirect') || '/yonetim/uyari'
              );
            }, waitMs);
            return;
          }

          const msg =
            (data && data.error) ||
            (xhr.status === 413 ? i18n.fileTooLarge : null) ||
            i18n.networkError ||
            'İşlem sırasında bir hata oluştu.';
          handleUploadError(msg, data && data.nextIdempotencyKey);
        };

        xhr.ontimeout = () => {
          handleUploadError(
            i18n.timeoutError || 'İşlem zaman aşımına uğradı. Lütfen tekrar deneyin.',
            null
          );
        };

        xhr.onerror = () => {
          handleUploadError(
            i18n.networkError || 'Ağ hatası oluştu. Lütfen tekrar deneyin.',
            null
          );
        };

        xhr.onabort = () => {
          handleUploadError(
            i18n.networkError || 'Yükleme iptal edildi. Lütfen tekrar deneyin.',
            null
          );
        };

        xhr.send(formData);
      });
    });
  }

  // Tüm bileşenleri DOM hazır olduğunda başlat
  document.addEventListener('DOMContentLoaded', () => {
    initSidebarFloatingDock();
    initAdminWarnOrbitalLoader();
  });
})(window);
