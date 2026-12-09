(function initUnifiedRegisterWizard(global) {
  'use strict';

  function normalizeText(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function formatMsg(template, vars) {
    let out = String(template || '');
    const entries = Object.entries(vars || {});
    for (let i = 0; i < entries.length; i += 1) {
      out = out.replace(new RegExp('\\{' + entries[i][0] + '\\}', 'g'), String(entries[i][1] == null ? '' : entries[i][1]));
    }
    return out;
  }

  function isSafeHttpUrl(url) {
    if (typeof url !== 'string' || !url.trim()) return false;
    try {
      const parsed = new URL(url.trim());
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch (_) {
      return false;
    }
  }

  function initDiscordPendingPolling() {
    const refreshBtn = document.getElementById('btnPendingRefresh');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => global.location.reload());
    }

    const pollRoot = document.getElementById('discordPendingPollRoot');
    if (!pollRoot) return;
    const pollUrl = pollRoot.getAttribute('data-poll-url') || '/kayit/durum';
    const pollMs = Math.max(5000, Number(pollRoot.getAttribute('data-poll-ms')) || 15000);
    let timerId = null;

    async function checkOnce() {
      if (document.hidden) return;
      try {
        const res = await fetch(pollUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!data || !data.ok) return;
        if (data.registered || data.state === 'approved' || data.state === 'rejected') {
          if (timerId) global.clearInterval(timerId);
          global.location.reload();
        }
      } catch (_) {}
    }

    timerId = global.setInterval(checkOnce, pollMs);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) checkOnce();
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initDiscordPendingPolling();

    const root = document.getElementById('unifiedRegisterWizardRoot');
    const configEl = document.getElementById('unifiedRegisterWizardConfig');
    const form = document.getElementById('unifiedRegisterForm');
    if (!root || !configEl || !form) return;

    let cfg = {};
    try {
      cfg = JSON.parse(configEl.getAttribute('data-config') || '{}');
    } catch (_) {
      return;
    }

    const mode = cfg.mode === 'google' ? 'google' : 'discord';
    const askGender = Boolean(cfg.askGender);
    const stepsOrder = Array.isArray(cfg.stepsOrder) && cfg.stepsOrder.length > 0
      ? cfg.stepsOrder
      : (mode === 'google' ? ['consents', 'games', 'survey', 'summary'] : ['games', 'gender', 'survey', 'summary']);
    const i18n = cfg.i18n || {};
    const gamesMetaList = Array.isArray(cfg.games) ? cfg.games : [];
    const gamesMetaById = new Map(gamesMetaList.map((g) => [g.id, g]));

    root.classList.add('is-stepper-ready');
    form.noValidate = true;

    form.querySelectorAll('[data-js-only]').forEach((el) => {
      el.hidden = false;
    });

    const stepPanels = Array.from(form.querySelectorAll('[data-wizard-step-panel]'));
    const stepNavBtns = Array.from(root.querySelectorAll('[data-wizard-step-nav]'));
    const checkboxes = Array.from(form.querySelectorAll('input[type="checkbox"][name="games"]'));
    const genderRadios = Array.from(form.querySelectorAll('input[type="radio"][name="gender"]'));
    const ageRadios = Array.from(form.querySelectorAll('input[type="radio"][name="ageGroup"]'));
    const gameFieldWrappers = Array.from(form.querySelectorAll('[data-wizard-game-field]'));

    const nameInput = document.getElementById('regName');
    const nameCounter = document.getElementById('wizNameCounter');
    const selectedCountEl = document.getElementById('wizSelectedGamesCount');
    const under13Block = document.getElementById('wizUnder13Block');
    const parentBox = document.getElementById('wizParentConsentBox');
    const btnRobloxLookup = document.getElementById('wizBtnRobloxLookup');
    const robloxInput = document.getElementById('username-roblox');
    const robloxLookupCard = document.getElementById('wizRobloxLookupCard');
    const robloxPreSubmitWarning = document.getElementById('wizRobloxPreSubmitWarning');
    const submitBtn = document.getElementById('wizBtnSubmit');

    let currentStepIdx = Math.max(0, stepsOrder.indexOf(cfg.initialStepKey || stepsOrder[0]));
    let lastLookupState = null; // { query, status, alreadyRegistered, user }
    let warningConfirmedOnce = false;

    function setError(id, msg, containerEl) {
      const el = document.getElementById(id);
      if (el) el.textContent = msg || '';
      if (containerEl) containerEl.classList.toggle('has-error', Boolean(msg));
    }

    function getSelectedGameIds() {
      return checkboxes.filter((cb) => cb.checked).map((cb) => cb.value);
    }

    function getSelectedGender() {
      const checked = genderRadios.find((r) => r.checked);
      return checked ? checked.value : '';
    }

    function getSelectedAgeGroup() {
      const checked = ageRadios.find((r) => r.checked);
      return checked ? checked.value : '';
    }

    function syncAgeUI() {
      if (mode !== 'google') return;
      const age = getSelectedAgeGroup();
      form.querySelectorAll('.gs-age-card').forEach((card) => {
        const inp = card.querySelector('input[type="radio"]');
        card.classList.toggle('is-selected', Boolean(inp && inp.checked));
      });
      if (under13Block) under13Block.hidden = age !== 'under_13';
      if (parentBox) parentBox.hidden = age !== '13_17';
      if (age !== 'under_13') setError('wiz-error-age', '');
    }

    function updateCardsVisuals() {
      checkboxes.forEach((cb) => {
        const card = cb.closest('.reg-game-card');
        if (card) card.classList.toggle('is-selected', cb.checked);
      });

      const count = getSelectedGameIds().length;
      if (selectedCountEl) {
        selectedCountEl.innerHTML = '';
        selectedCountEl.appendChild(document.createTextNode((i18n.selectedCountPrefix || '') + ' '));
        const strongEl = document.createElement('strong');
        strongEl.textContent = String(count);
        selectedCountEl.appendChild(strongEl);
        selectedCountEl.appendChild(document.createTextNode(' / ' + (cfg.maxGames || 4)));
      }

      const gamesNextBtn = form.querySelector('[data-wizard-next="games"]');
      if (gamesNextBtn) {
        gamesNextBtn.disabled = count === 0;
        gamesNextBtn.setAttribute('aria-disabled', count === 0 ? 'true' : 'false');
      }

      genderRadios.forEach((radio) => {
        const card = radio.closest('.reg-gender-card');
        if (card) card.classList.toggle('is-selected', radio.checked);
      });
    }

    function syncVisibleGameFields() {
      const selected = new Set(getSelectedGameIds());
      gameFieldWrappers.forEach((wrapper) => {
        const gid = wrapper.getAttribute('data-wizard-game-field');
        const visible = selected.has(gid);
        wrapper.hidden = !visible;
        const input = wrapper.querySelector('.reg-game-username-input');
        if (input) input.disabled = !visible;
      });
    }

    function renderSummary() {
      const nick = nameInput ? normalizeText(nameInput.value) : '';
      const selected = getSelectedGameIds();
      const rbSelected = selected.includes('roblox');
      const rbName =
        rbSelected && lastLookupState && lastLookupState.user && (lastLookupState.user.name || lastLookupState.user.username)
          ? (lastLookupState.user.name || lastLookupState.user.username)
          : rbSelected && robloxInput
            ? normalizeText(robloxInput.value)
            : '';

      const dispEl = document.getElementById('wizSummaryDisplayName');
      if (dispEl) {
        dispEl.textContent = rbName ? nick + ' | ' + rbName : nick || '—';
      }

      const genderValEl = document.getElementById('wizSummaryGenderValue');
      if (genderValEl && askGender) {
        const g = getSelectedGender();
        genderValEl.textContent = g === 'male' ? (i18n.genderMale || 'Erkek') : g === 'female' ? (i18n.genderFemale || 'Kadın') : '—';
      }

      const listEl = document.getElementById('wizSummaryGamesList');
      if (listEl) {
        listEl.innerHTML = '';
        selected.forEach((gid) => {
          const meta = gamesMetaById.get(gid);
          const inp = document.getElementById('username-' + gid);
          const val =
            gid === 'roblox' && lastLookupState && lastLookupState.user && (lastLookupState.user.name || lastLookupState.user.username)
              ? (lastLookupState.user.name || lastLookupState.user.username)
              : (inp ? normalizeText(inp.value) : '');
          const li = document.createElement('li');
          li.className = 'reg-games-summary-item';

          const left = document.createElement('span');
          left.className = 'reg-summary-game-label';
          const em = document.createElement('span');
          em.textContent = (meta && meta.emoji) || '🎮';
          const nm = document.createElement('strong');
          nm.textContent = (meta && meta.name) || gid;
          left.appendChild(em);
          left.appendChild(nm);

          const code = document.createElement('code');
          code.className = 'reg-summary-game-user';
          code.textContent = val || '—';

          li.appendChild(left);
          li.appendChild(code);
          listEl.appendChild(li);
        });
      }
    }

    function showStepByIndex(idx, shouldScroll) {
      currentStepIdx = Math.max(0, Math.min(stepsOrder.length - 1, idx));
      const activeKey = stepsOrder[currentStepIdx];

      stepPanels.forEach((panel) => {
        panel.hidden = panel.getAttribute('data-wizard-step-panel') !== activeKey;
      });

      stepNavBtns.forEach((btn) => {
        const key = btn.getAttribute('data-wizard-step-nav');
        const stepPos = stepsOrder.indexOf(key);
        const circle = btn.querySelector('.register-step-circle');
        btn.classList.remove('is-active', 'is-done', 'is-idle');
        if (stepPos === currentStepIdx) {
          btn.classList.add('is-active');
          btn.setAttribute('aria-selected', 'true');
          if (circle) circle.textContent = String(stepPos + 1);
        } else if (stepPos < currentStepIdx) {
          btn.classList.add('is-done');
          btn.setAttribute('aria-selected', 'false');
          if (circle) circle.textContent = '✓';
        } else {
          btn.classList.add('is-idle');
          btn.setAttribute('aria-selected', 'false');
          if (circle) circle.textContent = String(stepPos + 1);
        }
      });

      syncVisibleGameFields();
      updateCardsVisuals();
      if (activeKey === 'summary') renderSummary();

      if (shouldScroll) {
        const activePanel = stepPanels.find((p) => p.getAttribute('data-wizard-step-panel') === activeKey);
        if (activePanel && typeof activePanel.scrollIntoView === 'function') {
          activePanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }

    function validateConsentsStep(showError) {
      if (mode !== 'google') return true;
      let ok = true;
      const age = getSelectedAgeGroup();
      setError('wiz-error-age', '');
      setError('wiz-error-parent', '');
      setError('wiz-error-kvkk', '');
      setError('wiz-error-c', '');
      setError('wiz-error-e', '');
      setError('wiz-error-rules', '');

      if (age === 'under_13') {
        if (showError) setError('wiz-error-age', i18n.errUnder13);
        ok = false;
      } else if (!age) {
        if (showError) setError('wiz-error-age', i18n.errAgeRequired);
        ok = false;
      } else if (age === '13_17') {
        const parentChk = document.getElementById('parentConsentCheck');
        if (!parentChk || !parentChk.checked) {
          if (showError) setError('wiz-error-parent', i18n.errParentConsentRequired);
          ok = false;
        }
      }

      const kvkk = document.getElementById('consentKvkkCheck');
      const cChk = document.getElementById('consentCCheck');
      const eChk = document.getElementById('consentECheck');
      const rules = document.getElementById('consentRulesCheck');

      if (!kvkk || !kvkk.checked) {
        if (showError) setError('wiz-error-kvkk', i18n.errKvkkRequired);
        ok = false;
      }
      if (cChk && !cChk.checked) {
        if (showError) setError('wiz-error-c', i18n.errTransferRequired);
        ok = false;
      }
      if (eChk && !eChk.checked) {
        if (showError) setError('wiz-error-e', i18n.errStaffShareRequired);
        ok = false;
      }
      if (!rules || !rules.checked) {
        if (showError) setError('wiz-error-rules', i18n.errRulesRequired);
        ok = false;
      }
      return ok;
    }

    function validateGamesStep(showError) {
      if (getSelectedGameIds().length === 0) {
        if (showError) setError('wiz-error-games', i18n.errNoGameSelected || '');
        return false;
      }
      setError('wiz-error-games', '');
      return true;
    }

    function validateGenderStep(showError) {
      if (!askGender) return true;
      const g = getSelectedGender();
      if (g !== 'male' && g !== 'female') {
        if (showError) setError('wiz-error-gender', i18n.errSelectGender || '');
        return false;
      }
      setError('wiz-error-gender', '');
      return true;
    }

    function validateNameInput(showError) {
      if (!nameInput) return true;
      const val = normalizeText(nameInput.value);
      const groupEl = nameInput.closest('.form-group');
      if (nameCounter) nameCounter.textContent = val.length + '/32';

      if (val.length < 2 || val.length > 32) {
        if (showError) setError('wiz-error-name', i18n.errNameLength || '', groupEl);
        return false;
      }
      if (mode === 'google') {
        if (/@everyone|@here|<@[!&]?\d+>|(?:^|\s)@\S+/i.test(val)) {
          if (showError) setError('wiz-error-name', i18n.errNickMention || i18n.errNameLength, groupEl);
          return false;
        }
        if (/https?:\/\/|www\.|discord\.gg\//i.test(val)) {
          if (showError) setError('wiz-error-name', i18n.errNickLink || i18n.errNameLength, groupEl);
          return false;
        }
      }
      setError('wiz-error-name', '', groupEl);
      return true;
    }

    function validateGameField(wrapper, showError) {
      const gid = wrapper.getAttribute('data-wizard-game-field');
      const input = wrapper.querySelector('.reg-game-username-input');
      const counterEl = document.getElementById('wiz-counter-' + gid);
      const min = parseInt(wrapper.getAttribute('data-min') || '2', 10);
      const max = parseInt(wrapper.getAttribute('data-max') || '32', 10);
      const regexStr = wrapper.getAttribute('data-regex') || '';

      if (!input || input.disabled) return true;
      const val = normalizeText(input.value);
      if (counterEl) counterEl.textContent = val.length + '/' + max;

      const meta = gamesMetaById.get(gid);
      const gameName = meta ? meta.name : gid;
      let errMsg = '';
      if (!val) {
        errMsg = formatMsg(i18n.errGameUsernameRequired, { game: gameName });
      } else if (val.length < min || val.length > max) {
        errMsg =
          regexStr && gid === 'minecraft'
            ? formatMsg(i18n.errMinecraftUsername, { game: gameName, min, max })
            : formatMsg(i18n.errGameUsernameLength, { game: gameName, min, max });
      } else if (regexStr) {
        try {
          if (!new RegExp(regexStr).test(val)) {
            errMsg =
              gid === 'minecraft'
                ? formatMsg(i18n.errMinecraftUsername, { game: gameName, min, max })
                : formatMsg(i18n.errGameUsernamePattern, { game: gameName, min, max });
          }
        } catch (_) {}
      }

      if (errMsg) {
        if (showError) setError('wiz-error-game-' + gid, errMsg, wrapper);
        return false;
      }
      setError('wiz-error-game-' + gid, '', wrapper);
      return true;
    }

    function validateSurveyStep(showError) {
      let ok = true;
      let firstInvalid = null;
      if (!validateNameInput(showError)) {
        ok = false;
        firstInvalid = nameInput;
      }
      const selectedSet = new Set(getSelectedGameIds());
      gameFieldWrappers.forEach((wrapper) => {
        const gid = wrapper.getAttribute('data-wizard-game-field');
        if (!selectedSet.has(gid)) return;
        if (!validateGameField(wrapper, showError)) {
          ok = false;
          if (!firstInvalid) firstInvalid = wrapper.querySelector('.reg-game-username-input');
        }
      });

      if (ok && mode === 'google' && selectedSet.has('roblox') && robloxInput) {
        const val = normalizeText(robloxInput.value);
        const isVerified =
          lastLookupState &&
          lastLookupState.status === 'FOUND' &&
          !lastLookupState.alreadyRegistered &&
          lastLookupState.query.toLowerCase() === val.toLowerCase();
        if (!isVerified && lastLookupState && (lastLookupState.status === 'NOT_FOUND' || lastLookupState.status === 'BANNED' || lastLookupState.alreadyRegistered)) {
          if (showError) setError('wiz-error-game-roblox', i18n.errRobloxVerifyRequired || '');
          ok = false;
          firstInvalid = robloxInput;
        }
      }

      if (!ok && firstInvalid && showError) {
        try { firstInvalid.focus(); } catch (_) {}
      }
      return ok;
    }

    function validateStepKey(stepKey, showError) {
      if (stepKey === 'consents') return validateConsentsStep(showError);
      if (stepKey === 'games') return validateGamesStep(showError);
      if (stepKey === 'gender') return validateGenderStep(showError);
      if (stepKey === 'survey') return validateSurveyStep(showError);
      return true;
    }

    // Event bindings
    ageRadios.forEach((r) => r.addEventListener('change', syncAgeUI));

    checkboxes.forEach((cb) => {
      cb.addEventListener('change', () => {
        const errEl = document.getElementById('wiz-error-games');
        if (errEl && errEl.textContent) validateGamesStep(true);
        updateCardsVisuals();
        syncVisibleGameFields();
      });
      const labelCard = cb.closest('.reg-game-card');
      if (labelCard) {
        labelCard.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            cb.checked = !cb.checked;
            cb.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
      }
    });

    genderRadios.forEach((radio) => {
      radio.addEventListener('change', () => {
        setError('wiz-error-gender', '');
        updateCardsVisuals();
      });
      const labelCard = radio.closest('.reg-gender-card');
      if (labelCard) {
        labelCard.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            radio.checked = true;
            radio.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
      }
    });

    form.querySelectorAll('[data-wizard-next]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-wizard-next');
        const idx = stepsOrder.indexOf(key);
        if (validateStepKey(key, true) && idx >= 0 && idx < stepsOrder.length - 1) {
          showStepByIndex(idx + 1, true);
        }
      });
    });

    form.querySelectorAll('[data-wizard-prev]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-wizard-prev');
        const idx = stepsOrder.indexOf(key);
        if (idx > 0) showStepByIndex(idx - 1, true);
      });
    });

    stepNavBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetKey = btn.getAttribute('data-wizard-step-nav');
        const targetIdx = stepsOrder.indexOf(targetKey);
        if (targetIdx < 0 || targetIdx === currentStepIdx) return;
        if (targetIdx < currentStepIdx) {
          showStepByIndex(targetIdx, true);
          return;
        }
        for (let i = 0; i < targetIdx; i += 1) {
          if (!validateStepKey(stepsOrder[i], true)) {
            showStepByIndex(i, true);
            return;
          }
        }
        showStepByIndex(targetIdx, true);
      });
    });

    if (nameInput) {
      nameInput.addEventListener('input', () => {
        const errEl = document.getElementById('wiz-error-name');
        validateNameInput(Boolean(errEl && errEl.textContent));
      });
      nameInput.addEventListener('blur', () => {
        if (normalizeText(nameInput.value).length > 0) validateNameInput(true);
      });
    }

    gameFieldWrappers.forEach((wrapper) => {
      const gid = wrapper.getAttribute('data-wizard-game-field');
      const input = wrapper.querySelector('.reg-game-username-input');
      const errEl = document.getElementById('wiz-error-game-' + gid);
      if (!input) return;

      input.addEventListener('input', () => {
        const hadError = Boolean(errEl && errEl.textContent);
        const val = normalizeText(input.value);
        validateGameField(wrapper, hadError || val.length > 0);
        if (gid === 'roblox' && lastLookupState && val !== lastLookupState.query) {
          lastLookupState = null;
          warningConfirmedOnce = false;
          if (robloxPreSubmitWarning) {
            robloxPreSubmitWarning.hidden = true;
            robloxPreSubmitWarning.textContent = '';
          }
        }
      });

      input.addEventListener('blur', () => {
        if (normalizeText(input.value).length > 0) validateGameField(wrapper, true);
      });
    });

    // Roblox "Kontrol et"
    function renderLookupCard(payload) {
      if (!robloxLookupCard) return;
      robloxLookupCard.innerHTML = '';
      robloxLookupCard.classList.remove('is-found', 'is-danger', 'is-warning');
      if (!payload) {
        robloxLookupCard.hidden = true;
        return;
      }

      const status = String(payload.status || 'TEMPORARY_ERROR').toUpperCase();
      const message = String(payload.message || payload.error || '');

      if (status === 'FOUND' && payload.user) {
        const isDup = Boolean(payload.alreadyRegistered);
        robloxLookupCard.classList.add(isDup ? 'is-warning' : 'is-found');

        const inner = document.createElement('div');
        inner.className = 'reg-lookup-found-row';

        if (isSafeHttpUrl(payload.user.avatarUrl)) {
          const avName = payload.user.displayName || payload.user.name || payload.user.username || 'R';
          if (window.UiAvatar && typeof window.UiAvatar.createElement === 'function') {
            inner.appendChild(
              window.UiAvatar.createElement({
                src: payload.user.avatarUrl,
                name: avName,
                alt: payload.user.name || payload.user.username || 'Roblox',
                size: 'lg',
                customPx: 48,
                extraClass: 'reg-lookup-avatar',
              })
            );
          }
        }

        const meta = document.createElement('div');
        meta.className = 'reg-lookup-meta';

        const titleRow = document.createElement('div');
        titleRow.className = 'reg-lookup-user-title';
        const displayEl = document.createElement('strong');
        displayEl.textContent = payload.user.displayName || payload.user.name || payload.user.username || '';
        const handleEl = document.createElement('span');
        handleEl.className = 'reg-lookup-handle';
        handleEl.textContent = '@' + (payload.user.name || payload.user.username || '');
        titleRow.appendChild(displayEl);
        titleRow.appendChild(handleEl);
        meta.appendChild(titleRow);

        const statusLine = document.createElement('div');
        statusLine.className = 'reg-lookup-status-text';
        statusLine.textContent = message;
        meta.appendChild(statusLine);
        inner.appendChild(meta);

        if (isSafeHttpUrl(payload.user.profileUrl)) {
          const link = document.createElement('a');
          link.className = 'btn btn-secondary btn-sm reg-lookup-profile-link';
          link.href = payload.user.profileUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = i18n.robloxProfileOpen || 'Roblox ↗';
          inner.appendChild(link);
        }
        robloxLookupCard.appendChild(inner);
      } else {
        robloxLookupCard.classList.add(
          status === 'NOT_FOUND' || status === 'BANNED' ? 'is-danger' : 'is-warning'
        );
        const msgBox = document.createElement('div');
        msgBox.className = 'reg-lookup-status-text';
        msgBox.textContent = message || i18n.robloxLookupTempError || '';
        robloxLookupCard.appendChild(msgBox);
      }

      robloxLookupCard.hidden = false;
    }

    if (btnRobloxLookup && robloxInput) {
      btnRobloxLookup.addEventListener('click', async () => {
        const cleanQuery = normalizeText(robloxInput.value);
        if (!cleanQuery) {
          renderLookupCard({
            status: 'TEMPORARY_ERROR',
            message: i18n.robloxLookupInvalidQuery || '',
          });
          robloxInput.focus();
          return;
        }

        warningConfirmedOnce = false;
        if (robloxPreSubmitWarning) {
          robloxPreSubmitWarning.hidden = true;
          robloxPreSubmitWarning.textContent = '';
        }

        const labelSpan = btnRobloxLookup.querySelector('span');
        btnRobloxLookup.disabled = true;
        if (labelSpan) labelSpan.textContent = i18n.robloxCheckingBtn || '...';

        try {
          const url = `${cfg.robloxLookupUrl}?query=${encodeURIComponent(cleanQuery)}`;
          const response = await fetch(url, {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'X-CSRF-Token': cfg.csrfToken || '',
            },
            credentials: 'same-origin',
          });
          const data = await response.json().catch(() => null);
          if (!response.ok || !data) {
            renderLookupCard({
              status: 'TEMPORARY_ERROR',
              message: (data && (data.error || data.message)) || i18n.robloxLookupTempError || '',
            });
            return;
          }
          lastLookupState = {
            query: cleanQuery,
            status: String(data.status || '').toUpperCase(),
            alreadyRegistered: Boolean(data.alreadyRegistered),
            user: data.user || null,
          };
          renderLookupCard(data);
          if (lastLookupState.status === 'FOUND' && !lastLookupState.alreadyRegistered) {
            setError('wiz-error-game-roblox', '');
          }
        } catch (_) {
          renderLookupCard({
            status: 'TEMPORARY_ERROR',
            message: i18n.robloxLookupTempError || '',
          });
        } finally {
          btnRobloxLookup.disabled = false;
          if (labelSpan) labelSpan.textContent = i18n.robloxCheckBtn || 'Kontrol et 🔎';
        }
      });
    }

    // Form submit: validate all steps + double-submit lock + Orbital Loader
    form.addEventListener('submit', (e) => {
      if (form.dataset.submitted === 'true') {
        e.preventDefault();
        return;
      }

      for (let i = 0; i < stepsOrder.length; i += 1) {
        const key = stepsOrder[i];
        if (!validateStepKey(key, true)) {
          e.preventDefault();
          showStepByIndex(i, true);
          return;
        }
      }

      // Discord için başarısız lookup sonrası bir kez ek uyarı
      const selectedSet = new Set(getSelectedGameIds());
      const currentRobloxVal = robloxInput ? normalizeText(robloxInput.value) : '';
      const hasFailedLookup =
        mode === 'discord' &&
        selectedSet.has('roblox') &&
        lastLookupState &&
        lastLookupState.query === currentRobloxVal &&
        (lastLookupState.status === 'NOT_FOUND' ||
          lastLookupState.status === 'BANNED' ||
          lastLookupState.alreadyRegistered);

      if (hasFailedLookup && !warningConfirmedOnce) {
        e.preventDefault();
        warningConfirmedOnce = true;
        showStepByIndex(stepsOrder.indexOf('survey'), true);
        if (robloxPreSubmitWarning) {
          robloxPreSubmitWarning.textContent = i18n.robloxLookupWarningBeforeSubmit || '';
          robloxPreSubmitWarning.hidden = false;
          robloxPreSubmitWarning.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }

      form.dataset.submitted = 'true';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.classList.add('is-loading');
        const spinner = submitBtn.querySelector('.reg-btn-spinner');
        const label = submitBtn.querySelector('.reg-submit-label');
        if (spinner) spinner.hidden = false;
        if (label) label.textContent = submitBtn.getAttribute('data-submitting-text') || i18n.loaderVerifying || '';
      }

      if (global.NexusOrbitalOverlay && typeof global.NexusOrbitalOverlay.openIndeterminate === 'function') {
        global.NexusOrbitalOverlay.openIndeterminate(
          i18n.loaderVerifying || 'Doğrulanıyor…',
          i18n.loaderDesc || ''
        );
      }
    });

    global.addEventListener('pageshow', (event) => {
      if (event.persisted) {
        form.dataset.submitted = 'false';
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.classList.remove('is-loading');
        }
        if (global.NexusOrbitalOverlay && typeof global.NexusOrbitalOverlay.close === 'function') {
          global.NexusOrbitalOverlay.close();
        }
      }
    });

    syncAgeUI();
    showStepByIndex(currentStepIdx, false);

    if (nameInput && nameCounter) {
      nameCounter.textContent = normalizeText(nameInput.value).length + '/32';
    }
    gameFieldWrappers.forEach((wrapper) => {
      const gid = wrapper.getAttribute('data-wizard-game-field');
      const input = wrapper.querySelector('.reg-game-username-input');
      const counterEl = document.getElementById('wiz-counter-' + gid);
      const max = parseInt(wrapper.getAttribute('data-max') || '32', 10);
      if (input && counterEl) {
        counterEl.textContent = normalizeText(input.value).length + '/' + max;
      }
    });

    if (cfg.focusFieldId) {
      const targetEl = document.getElementById(cfg.focusFieldId);
      if (targetEl && typeof targetEl.focus === 'function') {
        global.setTimeout(() => {
          targetEl.focus();
          if (typeof targetEl.scrollIntoView === 'function') {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 80);
      }
    }
  });
})(window);
