const fs = require('fs');
const path = require('path');
const express = require('express');
const router = express.Router();

const authConfig = require('../config/auth.config');
const gamesConfig = require('../config/games.config');
const consentsConfig = require('../config/consents.config');
const botApiClient = require('../services/botApiClient');
const googleAuthService = require('../services/googleAuthService');
const { parseFrontmatter } = require('../utils/markdownRenderer');
const {
  getMemberStore,
  generateMemberId,
  generateApplicationId,
  toUnifiedGoogleId,
} = require('../services/memberStore');
const { getSiteApplicationSync } = require('../services/siteApplicationSync');
const { getChatStore } = require('../services/chatStore');
const { getSiteWarningStore } = require('../services/siteWarningStore');
const { chatSseHub } = require('../services/chatSseHub');
const {
  isGoogleSession,
  buildGoogleSessionUser,
  setRememberCookie,
  clearRememberCookie,
} = require('../middlewares/auth');
const { verifyCsrfToken, verifyCsrfRequest } = require('../middlewares/csrf');
const { generateIdempotencyKey, consumeIdempotencyKey } = require('../middlewares/idempotency');
const { googleSignupLimiter, robloxLookupLimiter } = require('../middlewares/rateLimiter');
const { validateNickname } = require('../utils/nicknameValidator');

function markPrivateNoIndex(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.locals.disableFeedbackPill = true;
  if (typeof req.applySeo === 'function') {
    req.applySeo({ noindex: true, isPublic: false });
  } else if (res.locals && res.locals.seo) {
    res.locals.seo.noindex = true;
    res.locals.seo.isPublic = false;
  }
}

function getValidPendingGoogle(req) {
  const pending = req.session && req.session.pendingGoogle;
  if (!pending || !pending.sub) return null;
  if (Date.now() - (Number(pending.createdAt) || 0) > authConfig.PENDING_GOOGLE_TTL_MS) {
    delete req.session.pendingGoogle;
    return null;
  }
  return pending;
}

function getCurrentGoogleMember(req) {
  if (!isGoogleSession(req)) return null;
  const memberId =
    (req.session.identity && req.session.identity.memberId) ||
    (req.session.user && req.session.user.memberId);
  if (!memberId) return null;
  return getMemberStore().findById(memberId);
}

function formatMsg(template, vars = {}) {
  let out = String(template || '');
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v ?? ''));
  }
  return out;
}

function localizeGameUsernameError(req, gameDef, valResult) {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const gameTitle = gamesConfig.pickLocalizedGameField(gameDef.name, lang, gameDef.id);
  const min = (gameDef.validate && gameDef.validate.min) || 2;
  const max = (gameDef.validate && gameDef.validate.max) || 32;

  if (valResult.reason === 'EMPTY') {
    return formatMsg(req.t('register.errGameUsernameRequired'), { game: gameTitle });
  }
  if (gameDef.validate && gameDef.validate.regex && gameDef.id === 'minecraft') {
    return formatMsg(req.t('register.errMinecraftUsername'), { game: gameTitle, min, max });
  }
  if (valResult.reason === 'REGEX_MISMATCH') {
    return formatMsg(req.t('register.errGameUsernamePattern'), { game: gameTitle, min, max });
  }
  return formatMsg(req.t('register.errGameUsernameLength'), { game: gameTitle, min, max });
}

function localizeNicknameError(req, reason) {
  if (reason === 'MENTION') return req.t('googleSignup.errNickMention');
  if (reason === 'INVITE' || reason === 'LINK') return req.t('googleSignup.errNickLink');
  if (reason === 'PROFANITY') return req.t('googleSignup.errNickProfanity');
  return req.t('googleSignup.errNickLength');
}

/**
 * Botun POST /api/site-applications hata kodlarını sade TR/EN mesajlara çevirir.
 * Ham bot hata ayrıntısı ASLA kullanıcıya sızdırılmaz.
 */
function mapBotSiteAppError(req, code, details, gamesList) {
  const cleanCode = String(code || '').toUpperCase();
  const fieldErrors = {};
  let globalError = null;
  let focusFieldId = null;

  switch (cleanCode) {
    case 'NAME_INVALID':
      fieldErrors.nickname = req.t('googleSignup.errNickLength');
      focusFieldId = 'regName';
      break;
    case 'AGE_INVALID':
      fieldErrors.ageGroup = req.t('googleSignup.errAgeRequired');
      focusFieldId = 'age-18-plus';
      break;
    case 'NO_GAME_SELECTED':
      fieldErrors.games = req.t('register.errNoGameSelected');
      focusFieldId = 'step1-games';
      break;
    case 'GAME_USERNAME_INVALID': {
      const gid = details && typeof details.game === 'string' ? details.game.toLowerCase() : '';
      const gDef = (gamesList || []).find((g) => g.id === gid);
      if (gDef) {
        const lang = req.lang === 'en' ? 'en' : 'tr';
        const gameName = gamesConfig.pickLocalizedGameField(gDef.name, lang, gDef.id);
        const min = (gDef.validate && gDef.validate.min) || 2;
        const max = (gDef.validate && gDef.validate.max) || 32;
        fieldErrors[`game_${gid}`] = formatMsg(req.t('register.errGameUsernameLength'), {
          game: gameName,
          min,
          max,
        });
        focusFieldId = `username-${gid}`;
      } else {
        globalError = req.t('register.errGenericRegistration');
      }
      break;
    }
    case 'ROBLOX_NOT_FOUND':
      fieldErrors.game_roblox = req.t('register.errRobloxNotFound');
      focusFieldId = 'username-roblox';
      break;
    case 'ROBLOX_BANNED':
      fieldErrors.game_roblox = req.t('register.errRobloxBanned');
      focusFieldId = 'username-roblox';
      break;
    case 'ROBLOX_ALREADY_REGISTERED':
      fieldErrors.game_roblox = req.t('register.errRobloxAlreadyRegistered');
      focusFieldId = 'username-roblox';
      break;
    case 'ROBLOX_LOOKUP_FAILED':
      fieldErrors.game_roblox = req.t('register.errRobloxLookupFailed');
      focusFieldId = 'username-roblox';
      break;
    case 'PENDING_EXISTS':
      globalError = req.t('appStatus.errPendingExists');
      break;
    default:
      globalError = req.t('register.errGenericRegistration');
      break;
  }

  return { fieldErrors, globalError, focusFieldId };
}

function buildEmptySignupForm(gamesList) {
  const usernames = {};
  for (const g of gamesList || []) {
    usernames[g.id] = '';
  }
  return {
    ageGroup: '',
    parentConsent: false,
    consentKvkk: false,
    consentRules: false,
    consentA: false,
    consentB: true,
    consentC: false,
    consentE: false,
    gender: '',
    games: [],
    nickname: '',
    usernames,
  };
}

function buildPrefilledSignupForm(member, gamesList) {
  const base = buildEmptySignupForm(gamesList);
  if (!member) return base;
  const consentIds = new Set((Array.isArray(member.consents) ? member.consents : []).map((c) => c.id));
  const selectedGames = [];
  for (const g of Array.isArray(member.games) ? member.games : []) {
    if (!g || !g.id) continue;
    selectedGames.push(g.id);
    if (g.username) base.usernames[g.id] = g.username;
  }
  return {
    ...base,
    ageGroup: member.ageGroup || '',
    parentConsent: Boolean(member.parentConsent || consentIds.has('parent_guardian_consent')),
    consentKvkk: consentIds.has('kvkk_notice'),
    consentRules: consentIds.has('general_rules'),
    consentA: consentIds.has('chat_moderation_review'),
    consentB: member.privacy ? Boolean(member.privacy.showGamesInChat) : consentIds.has('chat_profile_game_usernames'),
    consentC: consentIds.has('international_data_transfer'),
    consentE: consentIds.has('google_application_staff_review'),
    gender: member.gender || '',
    games: selectedGames,
    nickname: member.nickname || '',
  };
}

function extractSignupForm(body, gamesList) {
  const b = body && typeof body === 'object' ? body : {};
  const rawGamesInput = b.games !== undefined ? b.games : b['games[]'];
  const rawGamesArr = Array.isArray(rawGamesInput)
    ? rawGamesInput
    : typeof rawGamesInput === 'string' && rawGamesInput.trim() !== ''
      ? [rawGamesInput]
      : [];
  const rawGameIds = rawGamesArr.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);

  const usernames = {};
  const bodyUsernames = b.usernames && typeof b.usernames === 'object' ? b.usernames : {};
  for (const g of gamesList || []) {
    const rawVal = bodyUsernames[g.id] !== undefined ? bodyUsernames[g.id] : b[`username_${g.id}`];
    usernames[g.id] = gamesConfig.normalizeWhitespace(typeof rawVal === 'string' ? rawVal : '');
  }

  const isTruthy = (v) => v === true || v === 'true' || v === '1' || v === 'on' || v === 'yes';
  const rawNick = typeof b.nickname === 'string' ? b.nickname : (typeof b.name === 'string' ? b.name : '');

  return {
    ageGroup: String(b.ageGroup || '').trim(),
    parentConsent: isTruthy(b.parentConsent),
    consentKvkk: isTruthy(b.consent_kvkk_notice),
    consentRules: isTruthy(b.consent_general_rules),
    consentA: isTruthy(b.consent_chat_moderation_review),
    consentB: isTruthy(b.consent_chat_profile_game_usernames),
    consentC: isTruthy(b.consent_international_data_transfer),
    consentE: isTruthy(b.consent_google_application_staff_review),
    gender: String(b.gender || '').trim().toLowerCase(),
    rawGameIds,
    games: [...new Set(rawGameIds)],
    nickname: gamesConfig.normalizeWhitespace(rawNick),
    usernames,
  };
}

function getKvkkNoticeVersion(lang) {
  try {
    const safeLang = lang === 'en' ? 'en' : 'tr';
    const filePath = path.join(__dirname, '..', 'content', 'legal', safeLang, 'kvkk-aydinlatma.md');
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = parseFrontmatter(raw);
      if (parsed && parsed.meta && parsed.meta.version) {
        return String(parsed.meta.version);
      }
    }
  } catch (_) {}
  return '1.5';
}

function buildRenderLocals(req, {
  gamesList,
  gamesFallbackNotice = false,
  formData,
  fieldErrors = {},
  globalError = null,
  focusFieldId = null,
  idempotencyKey = '',
  isReapply = false,
}) {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  return {
    title: isReapply ? req.t('appStatus.reapplyHeading') : req.t('googleSignup.pageTitle'),
    isGoogleSignupPage: true,
    askGender: authConfig.isGoogleSignupAskGender(),
    gamesList: gamesList || [],
    gamesFallbackNotice: Boolean(gamesFallbackNotice),
    explicitConsents: consentsConfig.getExplicitConsents(lang),
    kvkkVersion: getKvkkNoticeVersion(lang),
    formData: formData || buildEmptySignupForm(gamesList),
    fieldErrors: fieldErrors || {},
    globalError,
    focusFieldId,
    idempotencyKey,
    isReapply: Boolean(isReapply),
  };
}

function canMemberReapply(member, nowMs = Date.now()) {
  if (!member) return { ok: false, reason: 'NOT_FOUND', maxRejectionsReached: false };
  const rejectCount = Number(member.rejectCount) || 0;
  const maxRejectionsReached = rejectCount >= authConfig.MAX_APPLICATION_REJECTIONS;
  if (member.status === 'expired' || member.status === 'withdrawn') {
    if (maxRejectionsReached) {
      return { ok: false, reason: 'MAX_REJECTIONS', maxRejectionsReached: true };
    }
    return { ok: true, reason: null, maxRejectionsReached: false };
  }
  if (member.status === 'rejected') {
    if (maxRejectionsReached) {
      return { ok: false, reason: 'MAX_REJECTIONS', maxRejectionsReached: true };
    }
    const nextApplyAt = Number(member.nextApplyAt) || 0;
    if (nextApplyAt > nowMs) {
      return { ok: false, reason: 'COOLDOWN', maxRejectionsReached: false, nextApplyAt };
    }
    return { ok: true, reason: null, maxRejectionsReached: false };
  }
  return { ok: false, reason: 'INVALID_STATUS', maxRejectionsReached };
}

/**
 * Ortak Google başvuru / yeniden başvuru gönderim işleyicisi (C2 + C5).
 */
async function handleGoogleApplicationSubmit(req, res, { isReapply = false } = {}) {
  markPrivateNoIndex(req, res);

  const memberStore = getMemberStore();
  const syncService = getSiteApplicationSync();
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const askGender = authConfig.isGoogleSignupAskGender();

  let pending = null;
  let existingMember = null;

  if (isReapply) {
    existingMember = getCurrentGoogleMember(req);
    if (!existingMember) {
      return res.redirect('/giris');
    }
    if (existingMember.status === 'active') {
      return res.redirect('/');
    }
    if (existingMember.status === 'pending') {
      return res.redirect('/basvuru-durumu');
    }
    const reapplyCheck = canMemberReapply(existingMember);
    if (!reapplyCheck.ok) {
      req.session.appStatusFlash = {
        type: 'warning',
        text: reapplyCheck.maxRejectionsReached
          ? req.t('appStatus.maxRejectDesc')
          : req.t('appStatus.errCooldownActive'),
      };
      return req.session.save(() => res.redirect(303, '/basvuru-durumu'));
    }
  } else {
    if (req.session && req.session.user && req.session.user.id) {
      const m = getCurrentGoogleMember(req);
      if (m && ['pending', 'rejected', 'expired', 'withdrawn'].includes(m.status)) {
        return res.redirect('/basvuru-durumu');
      }
      return res.redirect('/');
    }
    pending = getValidPendingGoogle(req);
    if (!pending) {
      return res.redirect('/giris');
    }
  }

  const actorType = isReapply ? 'site-service' : 'site-guest';
  const actorId = isReapply ? 'site' : googleAuthService.deriveSiteGuestActorId(pending.sub);
  const gamesResult = await botApiClient.getGames({ actorType, actorId });
  const gamesList = gamesResult.games;
  const gamesById = new Map(gamesList.map((g) => [g.id, g]));
  const extracted = extractSignupForm(req.body, gamesList);

  const renderError = (statusCode, { fieldErrors = {}, globalError = null, focusFieldId = null }) =>
    res.status(statusCode).render(
      'pages/google-signup',
      buildRenderLocals(req, {
        gamesList,
        gamesFallbackNotice: Boolean(gamesResult.fallback),
        formData: extracted,
        fieldErrors,
        globalError,
        focusFieldId,
        idempotencyKey: generateIdempotencyKey(req),
        isReapply,
      })
    );

  // 1) Çift gönderim (Idempotency) kontrolü
  const idem = consumeIdempotencyKey(req);
  if (!idem.valid) {
    return renderError(409, { globalError: req.t('errors.duplicateSubmission') });
  }

  // 2) Adım 0 — Yaş grubu ve ayrılmış rıza/onay kontrolleri
  const fieldErrors = {};
  let focusFieldId = null;

  if (extracted.ageGroup === 'under_13') {
    fieldErrors.ageGroup = req.t('googleSignup.errUnder13');
    focusFieldId = focusFieldId || 'age-under-13';
  } else if (extracted.ageGroup === '13_17') {
    if (!extracted.parentConsent) {
      fieldErrors.parentConsent = req.t('googleSignup.errParentConsentRequired');
      focusFieldId = focusFieldId || 'parentConsentCheck';
    }
  } else if (extracted.ageGroup !== '18_plus') {
    fieldErrors.ageGroup = req.t('googleSignup.errAgeRequired');
    focusFieldId = focusFieldId || 'age-18-plus';
  }

  if (!extracted.consentKvkk) {
    fieldErrors.consentKvkk = req.t('googleSignup.errKvkkRequired');
    focusFieldId = focusFieldId || 'consentKvkkCheck';
  }
  if (!extracted.consentC) {
    fieldErrors.consentC = req.t('googleSignup.errTransferRequired');
    focusFieldId = focusFieldId || 'consentCCheck';
  }
  if (!extracted.consentE) {
    fieldErrors.consentE = req.t('googleSignup.errStaffShareRequired');
    focusFieldId = focusFieldId || 'consentECheck';
  }
  if (!extracted.consentRules) {
    fieldErrors.consentRules = req.t('googleSignup.errRulesRequired');
    focusFieldId = focusFieldId || 'consentRulesCheck';
  }

  // 3) Adım 1 — Oyun seçimi (1-4 geçerli oyun)
  if (extracted.rawGameIds.length === 0) {
    fieldErrors.games = req.t('register.errNoGameSelected');
    focusFieldId = focusFieldId || 'step1-games';
  } else if (extracted.rawGameIds.length > gamesConfig.MAX_REGISTRATION_GAMES) {
    fieldErrors.games = formatMsg(req.t('register.errTooManyGames'), {
      max: gamesConfig.MAX_REGISTRATION_GAMES,
    });
    focusFieldId = focusFieldId || 'step1-games';
  } else if (new Set(extracted.rawGameIds).size !== extracted.rawGameIds.length) {
    fieldErrors.games = req.t('register.errDuplicateGame');
    focusFieldId = focusFieldId || 'step1-games';
  } else if (extracted.rawGameIds.some((id) => !gamesById.has(id))) {
    fieldErrors.games = req.t('register.errInvalidGame');
    focusFieldId = focusFieldId || 'step1-games';
  }

  // 3.5) İsteğe bağlı Cinsiyet adımı (GOOGLE_SIGNUP_ASK_GENDER=true ise zorunlu)
  if (askGender && extracted.gender !== 'male' && extracted.gender !== 'female') {
    fieldErrors.gender = req.t('register.errSelectGender');
    focusFieldId = focusFieldId || 'gender-male';
  }

  // 4) Adım 3 — Takma ad ve seçili oyun kullanıcı adları
  const nickCheck = validateNickname(extracted.nickname);
  extracted.nickname = nickCheck.value;
  if (!nickCheck.ok) {
    fieldErrors.nickname = localizeNicknameError(req, nickCheck.reason);
    focusFieldId = focusFieldId || 'regName';
  }

  const selectedIdSet = new Set(extracted.games);
  const selectedGamesInOrder = gamesList.filter((g) => selectedIdSet.has(g.id));
  if (!fieldErrors.games) {
    for (const gameDef of selectedGamesInOrder) {
      const valResult = gamesConfig.validateGameUsername(gameDef, extracted.usernames[gameDef.id]);
      extracted.usernames[gameDef.id] = valResult.value;
      if (!valResult.ok) {
        fieldErrors[`game_${gameDef.id}`] = localizeGameUsernameError(req, gameDef, valResult);
        focusFieldId = focusFieldId || `username-${gameDef.id}`;
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return renderError(400, { fieldErrors, focusFieldId });
  }

  // 5) googleSub yasak ve mevcut başvuru kontrolü (Google başına en çok 1 bekleyen başvuru)
  if (!isReapply) {
    if (memberStore.isGoogleSubBanned(pending.sub)) {
      req.session.googleBlockedInfo = { status: 'banned', reason: '' };
      return req.session.save(() => res.redirect('/giris/askida'));
    }
    const existingBySub = memberStore.findByGoogleSub(pending.sub);
    if (existingBySub) {
      if (existingBySub.status === 'pending') {
        return renderError(409, { globalError: req.t('appStatus.errPendingExists') });
      }
      return renderError(409, { globalError: req.t('googleSignup.errGoogleAlreadyRegistered') });
    }
  }

  // 6) Roblox doğrulaması ve claim (seçildiyse)
  const hasRobloxSelected = selectedGamesInOrder.some((g) => g.id === 'roblox');
  const memberId = isReapply ? existingMember.id : generateMemberId();
  let verifiedRoblox = null;
  let claimAcquired = false;

  if (hasRobloxSelected) {
    const rbResult = await botApiClient.lookupRobloxAccount(extracted.usernames.roblox, {
      actorType: 'site-service',
      actorId: 'site',
      ignoreOwnerRef: isReapply ? memberId : undefined,
    });
    if (rbResult.offline) {
      return renderError(503, {
        fieldErrors: { game_roblox: req.t('register.errRobloxLookupFailed') },
        focusFieldId: 'username-roblox',
      });
    }
    if (rbResult.status === 'NOT_FOUND') {
      return renderError(400, {
        fieldErrors: { game_roblox: req.t('register.errRobloxNotFound') },
        focusFieldId: 'username-roblox',
      });
    }
    if (rbResult.status === 'BANNED') {
      return renderError(400, {
        fieldErrors: { game_roblox: req.t('register.errRobloxBanned') },
        focusFieldId: 'username-roblox',
      });
    }
    if (rbResult.status !== 'FOUND' || !rbResult.user || !rbResult.user.id) {
      return renderError(503, {
        fieldErrors: { game_roblox: req.t('register.errRobloxLookupFailed') },
        focusFieldId: 'username-roblox',
      });
    }
    if (
      rbResult.alreadyRegistered ||
      memberStore.findByRobloxId(rbResult.user.id, { excludeMemberId: isReapply ? memberId : null })
    ) {
      return renderError(409, {
        fieldErrors: { game_roblox: req.t('register.errRobloxAlreadyRegistered') },
        focusFieldId: 'username-roblox',
      });
    }
    verifiedRoblox = rbResult.user;

    // Claim kilidi başvuru anında alınır
    try {
      const claimRes = await botApiClient.claimSiteRobloxId(verifiedRoblox.id, memberId);
      if (!claimRes.ok) {
        if (claimRes.conflict) {
          return renderError(409, {
            fieldErrors: { game_roblox: req.t('register.errRobloxAlreadyRegistered') },
            focusFieldId: 'username-roblox',
          });
        }
        return renderError(503, { globalError: req.t('googleSignup.errBotOffline') });
      }
      claimAcquired = true;
    } catch (_) {
      return renderError(503, { globalError: req.t('googleSignup.errBotOffline') });
    }
  }

  // 7) Onay kayıtlarını hazırla (Madde E dahil)
  const nowTs = Date.now();
  const recordedConsents = [
    { id: 'kvkk_notice', version: getKvkkNoticeVersion(lang), at: nowTs },
    { id: 'general_rules', version: '1.0', at: nowTs },
  ];
  if (extracted.ageGroup === '13_17' && extracted.parentConsent) {
    recordedConsents.push({ id: 'parent_guardian_consent', version: '1.0', at: nowTs });
  }
  const consentA = consentsConfig.getExplicitConsentById('chat_moderation_review');
  const consentB = consentsConfig.getExplicitConsentById('chat_profile_game_usernames');
  const consentC = consentsConfig.getExplicitConsentById('international_data_transfer');
  const consentE = consentsConfig.getExplicitConsentById('google_application_staff_review');

  if (extracted.consentA && consentA) {
    recordedConsents.push({ id: consentA.id, version: consentA.version, at: nowTs });
  }
  if (extracted.consentB && consentB) {
    recordedConsents.push({ id: consentB.id, version: consentB.version, at: nowTs });
  }
  if (extracted.consentC && consentC) {
    recordedConsents.push({ id: consentC.id, version: consentC.version, at: nowTs });
  }
  if (extracted.consentE && consentE) {
    recordedConsents.push({ id: consentE.id, version: consentE.version, at: nowTs });
  }

  const finalGames = selectedGamesInOrder.map((g) => {
    if (g.id === 'roblox' && verifiedRoblox) {
      return {
        id: 'roblox',
        username: verifiedRoblox.name || verifiedRoblox.username || extracted.usernames.roblox,
        robloxId: String(verifiedRoblox.id),
        robloxAvatarUrl: verifiedRoblox.avatarUrl || '',
        robloxProfileUrl: verifiedRoblox.profileUrl || `https://www.roblox.com/users/${verifiedRoblox.id}/profile`,
      };
    }
    return {
      id: g.id,
      username: extracted.usernames[g.id],
    };
  });

  const applicationId = generateApplicationId();
  let savedMember = null;
  const previousSnapshot = isReapply ? JSON.parse(JSON.stringify(existingMember)) : null;

  if (isReapply) {
    const reapplyRes = memberStore.reapplyMember(memberId, {
      nickname: extracted.nickname,
      games: finalGames,
      ageGroup: extracted.ageGroup,
      parentConsent: extracted.ageGroup === '13_17' ? extracted.parentConsent : false,
      gender: askGender ? extracted.gender : null,
      applicationLang: lang,
      consents: recordedConsents,
      privacy: { showGamesInChat: Boolean(extracted.consentB) },
      applicationId,
      outboxState: 'queued',
      nowMs: nowTs,
    });
    if (!reapplyRes.ok) {
      if (claimAcquired && verifiedRoblox) {
        await botApiClient.releaseSiteRobloxClaim(verifiedRoblox.id, memberId).catch(() => null);
      }
      const errMsg =
        reapplyRes.code === 'ROBLOX_ALREADY_REGISTERED'
          ? req.t('register.errRobloxAlreadyRegistered')
          : req.t('googleSignup.errCreateFailed');
      return renderError(409, { globalError: errMsg });
    }
    savedMember = reapplyRes.member;
  } else {
    const createRes = memberStore.createMember({
      id: memberId,
      googleSub: pending.sub,
      email: pending.email,
      emailVerified: true,
      googleName: pending.googleName || '',
      nickname: extracted.nickname,
      games: finalGames,
      ageGroup: extracted.ageGroup,
      parentConsent: extracted.ageGroup === '13_17' ? extracted.parentConsent : false,
      gender: askGender ? extracted.gender : null,
      applicationLang: lang,
      consents: recordedConsents,
      privacy: { showGamesInChat: Boolean(extracted.consentB) },
      status: 'pending',
      applicationId,
      submittedAt: nowTs,
      outboxState: 'queued',
      nowMs: nowTs,
    });
    if (!createRes.ok) {
      if (claimAcquired && verifiedRoblox) {
        await botApiClient.releaseSiteRobloxClaim(verifiedRoblox.id, memberId).catch(() => null);
      }
      const errMsg =
        createRes.code === 'ROBLOX_ALREADY_REGISTERED'
          ? req.t('register.errRobloxAlreadyRegistered')
          : req.t('googleSignup.errCreateFailed');
      return renderError(409, { globalError: errMsg });
    }
    savedMember = createRes.member;
  }

  // 8) Bota POST /api/site-applications gönder (geçici hatada atomik outbox.jsonl kuyruğuna alır!)
  const dispatch = await syncService.submitOrEnqueue(savedMember, { nowMs: nowTs });
  if (!dispatch.ok) {
    // Kalıcı doğrulama hatası (400/409): oluşturulan/güncellenen pending kaydı ve yeni claim'i geri al
    if (claimAcquired && verifiedRoblox) {
      await botApiClient.releaseSiteRobloxClaim(verifiedRoblox.id, memberId).catch(() => null);
    }
    if (isReapply && previousSnapshot) {
      memberStore.updateMember(memberId, {
        status: previousSnapshot.status,
        nickname: previousSnapshot.nickname,
        games: previousSnapshot.games,
        outboxState: previousSnapshot.outboxState || null,
      });
    } else {
      memberStore.deleteMember(memberId);
    }
    const mapped = mapBotSiteAppError(
      req,
      dispatch.code,
      dispatch.res && dispatch.res.details,
      gamesList
    );
    const httpCode = dispatch.res && dispatch.res.httpStatus >= 400 && dispatch.res.httpStatus < 500
      ? dispatch.res.httpStatus
      : 400;
    return renderError(httpCode, mapped);
  }

  // Madde A onaylandıysa sohbet ilk kullanım onayını uyumlu kaydet
  if (extracted.consentA) {
    try {
      const unifiedId = toUnifiedGoogleId(savedMember.id);
      if (unifiedId) {
        getChatStore().recordConsent(unifiedId);
      }
    } catch (_) {}
  }

  // 9) Başvuru sahibine kısıtlı oturum aç (pw_remember aktif olmadan VERİLMEZ), /basvuru-durumu sayfasına PRG yönlendir
  const freshMember = memberStore.findById(savedMember.id) || savedMember;
  delete req.session.pendingGoogle;
  req.session.identity = { kind: 'google', memberId: freshMember.id };
  req.session.user = buildGoogleSessionUser(freshMember);
  clearRememberCookie(res);

  if (dispatch.queued) {
    req.session.appStatusFlash = {
      type: 'info',
      text: req.t('appStatus.outboxQueuedTitle'),
    };
  }

  return req.session.save(() => res.redirect(303, '/basvuru-durumu'));
}

// ============================================================================
// SİHİRBAZ VE ROBLOX KONTROL ROTALARI
// ============================================================================

/**
 * GET /uye-ol
 */
router.get('/uye-ol', async (req, res) => {
  markPrivateNoIndex(req, res);

  if (req.session && req.session.user && req.session.user.id) {
    const member = getCurrentGoogleMember(req);
    if (member && ['pending', 'rejected', 'expired', 'withdrawn'].includes(member.status)) {
      return res.redirect('/basvuru-durumu');
    }
    return res.redirect('/');
  }

  const pending = getValidPendingGoogle(req);
  if (!pending) {
    return res.redirect('/giris');
  }

  const guestActorId = googleAuthService.deriveSiteGuestActorId(pending.sub);
  const gamesResult = await botApiClient.getGames({
    actorType: 'site-guest',
    actorId: guestActorId,
  });

  return res.render(
    'pages/google-signup',
    buildRenderLocals(req, {
      gamesList: gamesResult.games,
      gamesFallbackNotice: Boolean(gamesResult.fallback),
      formData: buildEmptySignupForm(gamesResult.games),
      idempotencyKey: generateIdempotencyKey(req),
      isReapply: false,
    })
  );
});

/**
 * GET /uye-ol/roblox-kontrol
 */
router.get('/uye-ol/roblox-kontrol', verifyCsrfRequest, robloxLookupLimiter, async (req, res) => {
  markPrivateNoIndex(req, res);
  const pending = getValidPendingGoogle(req);
  const applicantMember = getCurrentGoogleMember(req);
  const isReapplyApplicant = Boolean(
    applicantMember && ['rejected', 'expired', 'withdrawn'].includes(applicantMember.status)
  );

  if (!pending && !isReapplyApplicant) {
    return res.status(401).json({
      code: 'AUTH_REQUIRED',
      status: 'TEMPORARY_ERROR',
      message: req.t('googleSignup.errSessionExpired'),
    });
  }

  const cleanQuery = gamesConfig.normalizeWhitespace(
    typeof req.query.query === 'string' ? req.query.query : ''
  );
  if (!cleanQuery || cleanQuery.length > 100) {
    return res.status(400).json({
      status: 'NOT_FOUND',
      user: null,
      alreadyRegistered: false,
      message: req.t('register.robloxLookupInvalidQuery'),
    });
  }

  const lookupOpts = isReapplyApplicant
    ? { actorType: 'site-service', actorId: 'site', ignoreOwnerRef: applicantMember.id }
    : { actorType: 'site-guest', actorId: googleAuthService.deriveSiteGuestActorId(pending.sub) };

  const result = await botApiClient.lookupRobloxAccount(cleanQuery, lookupOpts);

  let alreadyRegistered = Boolean(result.alreadyRegistered);
  if (result.status === 'FOUND' && result.user && result.user.id) {
    if (
      getMemberStore().findByRobloxId(result.user.id, {
        excludeMemberId: isReapplyApplicant ? applicantMember.id : null,
      })
    ) {
      alreadyRegistered = true;
    }
  }

  let message = '';
  if (result.status === 'FOUND') {
    message = alreadyRegistered
      ? req.t('register.robloxLookupAlreadyRegistered')
      : req.t('register.robloxLookupFound');
  } else if (result.status === 'NOT_FOUND') {
    message = req.t('register.robloxLookupNotFound');
  } else if (result.status === 'BANNED') {
    message = req.t('register.robloxLookupBanned');
  } else {
    message = req.t('register.robloxLookupTempError');
  }

  return res.json({
    status: result.status,
    user: result.user || null,
    alreadyRegistered,
    message,
  });
});

/**
 * POST /uye-ol
 */
router.post('/uye-ol', googleSignupLimiter, verifyCsrfToken, (req, res) =>
  handleGoogleApplicationSubmit(req, res, { isReapply: false })
);

// ============================================================================
// GOOGLE BAŞVURU DURUM SAYFASI, YOKLAMA, GERİ ÇEKME, YENİDEN BAŞVURU, HESAP SİL
// ============================================================================

async function renderApplicationStatusPage(req, res, member, { statusCode = 200, flash = null, deleteError = null } = {}) {
  const gamesResult = await botApiClient.getGames({ actorType: 'site-service', actorId: 'site' });
  const gamesById = new Map((gamesResult.games || []).map((g) => [g.id, g]));
  const enrichedGames = (Array.isArray(member.games) ? member.games : []).map((g) => {
    const def = gamesById.get(g.id);
    return {
      ...g,
      emoji: (def && def.emoji) || '🎮',
      name: (def && def.name) || { tr: g.id, en: g.id },
    };
  });

  const reapplyEval = canMemberReapply(member);
  const deleteReauthAt = (req.session && Number(req.session.googleDeleteReauthAt)) || 0;
  const deleteReauthValid =
    deleteReauthAt > 0 && Date.now() - deleteReauthAt <= authConfig.DELETE_REAUTH_MAX_AGE_MS;

  return res.status(statusCode).render('pages/application-status', {
    title: req.t('appStatus.pageTitle'),
    isApplicationStatusPage: true,
    member,
    enrichedGames,
    canReapply: reapplyEval.ok,
    isMaxRejectionsReached: reapplyEval.maxRejectionsReached,
    deleteReauthValid,
    googleAuthEnabled: authConfig.isGoogleEnabled(),
    statusFlash: flash,
    deleteError,
  });
}

/**
 * GET /basvuru-durumu
 */
router.get('/basvuru-durumu', async (req, res) => {
  markPrivateNoIndex(req, res);

  if (!req.session || !req.session.user || !req.session.user.id) {
    return res.redirect('/giris');
  }
  if (!isGoogleSession(req)) {
    return res.redirect('/kayit');
  }

  let member = getCurrentGoogleMember(req);
  if (!member) {
    return res.redirect('/giris');
  }

  if (member.status === 'pending') {
    member = (await getSiteApplicationSync().syncSingleMemberStatus(member.id)) || member;
  }

  if (member.status === 'active') {
    const memberStore = getMemberStore();
    req.session.user = buildGoogleSessionUser(member);
    if (!req.session.rememberSelector) {
      const remember = memberStore.createRememberToken(member.id, {
        userAgent: req.get('user-agent') || '',
      });
      req.session.rememberSelector = remember.selector;
      setRememberCookie(res, remember.cookieValue);
    }
    memberStore.updateMember(member.id, { pendingWelcomeNotice: false });
    req.session.welcomeFlash = { displayName: member.displayName };
    return req.session.save(() => res.redirect('/'));
  }

  if (member.status === 'suspended' || member.status === 'banned') {
    return res.redirect('/giris/askida');
  }

  const flash = req.session.appStatusFlash || null;
  delete req.session.appStatusFlash;
  return renderApplicationStatusPage(req, res, member, { flash });
});

/**
 * GET /api/basvuru-durumu
 * Durum sayfası açıkken 10 sn'de bir yoklanır (SSE gerekmez).
 */
router.get('/api/basvuru-durumu', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (!isGoogleSession(req)) {
    return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED' });
  }

  let member = getCurrentGoogleMember(req);
  if (!member) {
    return res.status(404).json({ ok: false, code: 'NOT_FOUND' });
  }

  if (member.status === 'pending') {
    member = (await getSiteApplicationSync().syncSingleMemberStatus(member.id)) || member;
  }

  if (member.status === 'active') {
    const memberStore = getMemberStore();
    req.session.user = buildGoogleSessionUser(member);
    if (!req.session.rememberSelector) {
      const remember = memberStore.createRememberToken(member.id, {
        userAgent: req.get('user-agent') || '',
      });
      req.session.rememberSelector = remember.selector;
      setRememberCookie(res, remember.cookieValue);
    }
    req.session.welcomeFlash = { displayName: member.displayName };
    memberStore.updateMember(member.id, { pendingWelcomeNotice: false });
    return req.session.save(() =>
      res.json({
        ok: true,
        status: 'active',
        displayName: member.displayName,
        redirectUrl: '/',
      })
    );
  }

  const reapplyEval = canMemberReapply(member);
  return res.json({
    ok: true,
    status: member.status,
    outboxState: member.outboxState || 'sent',
    outboxFailedAt: member.outboxFailedAt || null,
    rejectionReason: member.status === 'rejected' ? member.rejectionReason || null : null,
    rejectCount: Number(member.rejectCount) || 0,
    nextApplyAt: member.nextApplyAt || null,
    canReapply: reapplyEval.ok,
    maxRejectionsReached: reapplyEval.maxRejectionsReached,
  });
});

/**
 * POST /basvuru-durumu/geri-cek
 * Bekleyen başvuruyu geri çeker: outbox'tan siler, bota withdraw gönderir, Roblox claim'ini bırakır.
 */
router.post('/basvuru-durumu/geri-cek', verifyCsrfToken, async (req, res) => {
  markPrivateNoIndex(req, res);
  const member = getCurrentGoogleMember(req);
  if (!member) return res.redirect('/giris');
  if (member.status !== 'pending') return res.redirect(303, '/basvuru-durumu');

  const syncService = getSiteApplicationSync();
  const memberStore = getMemberStore();

  syncService.removeOutboxForMember(member.id);

  if (member.applicationId) {
    const wdRes = await botApiClient.withdrawSiteApplication(member.applicationId, member.id);
    if (wdRes.alreadyDecided && wdRes.currentStatus) {
      // Bot üzerinde tam o anda karara bağlanmış; güncel kararı çek ve uygula
      await syncService.syncSingleMemberStatus(member.id, { force: true });
      return res.redirect(303, '/basvuru-durumu');
    }
  }

  // Roblox claim'i varsa güvenli biçimde bırak
  const rbGame = (Array.isArray(member.games) ? member.games : []).find((g) => g && g.id === 'roblox');
  if (rbGame && rbGame.robloxId) {
    await botApiClient.releaseSiteRobloxClaim(rbGame.robloxId, member.id).catch(() => null);
  }

  memberStore.applyApplicationDecision(member.id, { status: 'withdrawn', nowMs: Date.now() });
  const fresh = memberStore.findById(member.id);
  if (fresh) {
    req.session.user = buildGoogleSessionUser(fresh);
  }
  req.session.appStatusFlash = {
    type: 'info',
    text: req.t('appStatus.flashWithdrawn'),
  };
  return req.session.save(() => res.redirect(303, '/basvuru-durumu'));
});

/**
 * POST /basvuru-durumu/tekrar-gonder
 * 24 saat boyunca bota ulaşılamadığı için outbox'tan düşen başvuruyu elle yeniden gönderir.
 */
router.post('/basvuru-durumu/tekrar-gonder', verifyCsrfToken, async (req, res) => {
  markPrivateNoIndex(req, res);
  const member = getCurrentGoogleMember(req);
  if (!member) return res.redirect('/giris');
  if (member.status !== 'pending') return res.redirect(303, '/basvuru-durumu');

  const dispatch = await getSiteApplicationSync().submitOrEnqueue(member, { nowMs: Date.now() });
  if (dispatch.ok && !dispatch.queued) {
    req.session.appStatusFlash = { type: 'success', text: req.t('appStatus.flashResentSuccess') };
  } else if (dispatch.ok && dispatch.queued) {
    req.session.appStatusFlash = { type: 'info', text: req.t('appStatus.outboxQueuedTitle') };
  } else {
    req.session.appStatusFlash = { type: 'danger', text: req.t('appStatus.flashResentFailed') };
  }
  return req.session.save(() => res.redirect(303, '/basvuru-durumu'));
});

/**
 * GET /basvuru-durumu/yeniden-basvur
 * Reddedilen (24 sa doldu & rejectCount < 3), süresi dolan veya geri çekilen başvuru için ön dolu sihirbaz.
 */
router.get('/basvuru-durumu/yeniden-basvur', async (req, res) => {
  markPrivateNoIndex(req, res);
  const member = getCurrentGoogleMember(req);
  if (!member) return res.redirect('/giris');
  if (member.status === 'active') return res.redirect('/');
  if (member.status === 'pending') return res.redirect('/basvuru-durumu');

  const reapplyEval = canMemberReapply(member);
  if (!reapplyEval.ok) {
    req.session.appStatusFlash = {
      type: 'warning',
      text: reapplyEval.maxRejectionsReached
        ? req.t('appStatus.maxRejectDesc')
        : req.t('appStatus.errCooldownActive'),
    };
    return req.session.save(() => res.redirect(303, '/basvuru-durumu'));
  }

  const gamesResult = await botApiClient.getGames({ actorType: 'site-service', actorId: 'site' });
  return res.render(
    'pages/google-signup',
    buildRenderLocals(req, {
      gamesList: gamesResult.games,
      gamesFallbackNotice: Boolean(gamesResult.fallback),
      formData: buildPrefilledSignupForm(member, gamesResult.games),
      idempotencyKey: generateIdempotencyKey(req),
      isReapply: true,
    })
  );
});

/**
 * POST /basvuru-durumu/yeniden-basvur
 */
router.post('/basvuru-durumu/yeniden-basvur', googleSignupLimiter, verifyCsrfToken, (req, res) =>
  handleGoogleApplicationSubmit(req, res, { isReapply: true })
);

/**
 * POST /basvuru-durumu/hesap-sil
 * Başvuru aşamasındaki (pending/rejected/expired/withdrawn) Google kullanıcısının hesabını siler.
 */
router.post('/basvuru-durumu/hesap-sil', verifyCsrfToken, async (req, res) => {
  markPrivateNoIndex(req, res);
  const member = getCurrentGoogleMember(req);
  if (!member) return res.redirect('/giris');

  const deleteReauthAt = (req.session && Number(req.session.googleDeleteReauthAt)) || 0;
  const hasFreshReauth =
    deleteReauthAt > 0 && Date.now() - deleteReauthAt <= authConfig.DELETE_REAUTH_MAX_AGE_MS;

  if (!hasFreshReauth) {
    return renderApplicationStatusPage(req, res, member, {
      statusCode: 403,
      deleteError: req.t('googleProfile.errDeleteReauthRequired'),
    });
  }

  const confirmName = String((req.body && req.body.confirmDisplayName) || '').trim();
  const expectedName = String(member.displayName || member.nickname || '').trim();
  if (!confirmName || confirmName !== expectedName) {
    return renderApplicationStatusPage(req, res, member, {
      statusCode: 400,
      deleteError: req.t('googleProfile.errDeleteNameMismatch'),
    });
  }

  const syncService = getSiteApplicationSync();
  syncService.removeOutboxForMember(member.id);

  if (member.status === 'pending' && member.applicationId) {
    await botApiClient.withdrawSiteApplication(member.applicationId, member.id).catch(() => null);
  }

  const rbGame = (Array.isArray(member.games) ? member.games : []).find((g) => g && g.id === 'roblox');
  if (rbGame && rbGame.robloxId) {
    await botApiClient.releaseSiteRobloxClaim(rbGame.robloxId, member.id).catch(() => null);
  }

  const unifiedId = toUnifiedGoogleId(member.id);
  if (unifiedId) {
    try { chatSseHub.disconnectUser(unifiedId, 'account_deleted'); } catch (_) {}
    try { getChatStore().purgeUserData(unifiedId); } catch (_) {}
  }
  try { getSiteWarningStore().purgePersonalLinksForDeletedMember(member.id); } catch (_) {}

  getMemberStore().deleteMember(member.id);

  return req.session.destroy(() => {
    res.clearCookie('piyade.sid');
    clearRememberCookie(res);
    return res.redirect(303, '/?notice=account_deleted');
  });
});

module.exports = router;
