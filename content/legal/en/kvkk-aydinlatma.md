---
title: KVKK Privacy Notice
version: 1.8
lastUpdated: 2026-12-19
---

# Personal Data Protection Law (KVKK) Privacy Notice

This notice informs you clearly and transparently about how **Piyade World (Piyade Dünyası)** ({{SITE_URL}}) and its connected Discord community bot process your personal data under Turkish Law No. 6698 on the Protection of Personal Data ("KVKK").

## 1. Identity and Contact Details of the Data Controller

| Field | Value |
| --- | --- |
| Data Controller Name / Title | {{LEGAL_CONTROLLER_NAME}} |
| Address | {{LEGAL_ADDRESS}} |
| Email | {{LEGAL_EMAIL}} |
| Phone | {{LEGAL_PHONE}} |
| KEP Address | {{LEGAL_KEP}} |
| Trade Registry / MERSIS No. | {{LEGAL_REGISTRY_NO}} |
| Tax Office / Tax ID | {{LEGAL_TAX_NO}} |
| VERBIS Registration Status | {{LEGAL_VERBIS_STATUS}} |

## 2. Categories of Personal Data Processed (Actual Data Flow)

For Discord members, the website fetches membership and game data on demand from the connected Discord bot's internal REST API. For users who register directly without Discord via "Continue with Google", site member records are persisted atomically on the server volume (`members/`). Based on our actual codebase, we process:

- **Discord Identity & Session Data:** Discord user ID, username, display name, avatar URL, and server role/level information obtained via Discord OAuth2 (`identify` scope only — email is NOT requested). OAuth access tokens are never stored in session or exposed to the browser.
- **Google Sign-In & Staff-Reviewed Site Membership Data:** Unique Google subject identifier (`sub`), verified email address, and Google account name obtained via Google OpenID Connect (`openid email profile` with PKCE S256 and JWKS signature verification); age group (and parental consent declaration for ages 13–17), nickname, chosen games and game usernames (plus verified Roblox ID/avatar if selected), separate consent records, and privacy settings declared during signup. For new Google applications, only **nickname, game usernames, age group, and Roblox verification details** are transmitted to the Discord staff approval channel for review; **your Google email address and Google name are NEVER shown to staff or other members, and your Google profile photo (`picture`) is never stored.** If rejected, the staff member's rejection reason is shown to you on the application status page ("Staff note"); decided records are **automatically deleted by the bot 30 days after decision**. You may optionally link your Google login permanently to an existing Discord account.
- **Discord Community Registration, Roblox Verification & Language Preferences (Bot):** Name/nickname, gender selection, chosen games and usernames (`Roblox`, `CS2`, `Zula`, `Minecraft` — up to 4 games), public Roblox API verification data (Roblox ID, username, profile URL, account age, avatar — no Roblox login or cookies), `siteRobloxClaims` uniqueness mapping across Discord and site members, and language preferences (`/dil`, `localeHints`). Game usernames are shown on your site chat profile only when your explicit consent and privacy switch are enabled.
- **Profanity / Slang Detection Data (Bot):** Messages sent or edited in server channels (excluding commands, bots, the log channel, and registered Piyade AI threads) pass through a local filter first. If unmatched locally, `GEMINI_API_KEY` is configured, and cleaned text is at least 4 characters, **at most the first 800 characters** (with mentions, custom emojis, URLs, and allowed slang stripped; no user ID or channel info) may be sent to Google Gemini API for classification. Messages are not deleted; the bot database stores only per-user count and last timestamp (`profanityStats`), while Discord's staff profanity log channel receives up to 1,000 characters of the flagged message.
- **Game Activity, Voice Duration & Auto Voice Transfer Data (Bot):** Live `Playing` presence read solely via Discord's `Presence Intent` (no PC scan or Roblox session) to manage game activity roles, 10-second cancelable auto voice channel transfers and Salon 1 returns, daily mobile `/oyun` roles (reset at 00:00 TRT), and **current-month-only** cumulative game seconds (`activityStats`) and voice seconds (`activityVoice`, excluding AFK and private room lobby). No personal timeline is kept; disabling tracking (`tracking: false`) or leaving the server immediately deletes your monthly totals.
- **Daily Private Room Data (Bot):** For staff-created private voice rooms: channel ID, owner ID, room name, creation time, approved user IDs for that day, 15-minute join requests, and 10-minute lobby prompt records.
- **Discord Warning, Evidence & Staff Audit Logs (Bot):** Verbal and official disciplinary warnings (`M1–M13`, `D1–D3`, `Y1–Y5`), penalty point/tier summaries, evidence images uploaded to Discord's `WARNING_LOG` channel, `/kayıt-düzenle` last-edit metadata (`lastEditedAt`/`lastEditedBy`), Discord audit log embeds (`REGISTRATION_EDIT_LOG`, `WEB_AUDIT_LOG`), and site feedback (`feedback`).
- **Piyade AI Technical Metadata & Processing Data (Bot — Optional):** Messages written in a private Piyade AI thread (up to 2,000 chars + last 24 messages context) and — if enabled by staff — image prompts are sent to Google Gemini API to generate replies. **The bot never stores chat contents or generated images in its database**; it stores only thread metadata (`threadId`, `ownerId`, timestamps, message count), first-use consent (`version`, `at`), abuse counter/temporary ban (`bans`), and identity-free daily aggregate counters (`dailyCounters`).
- **Website General Chat, Private Chat & Moderation Data (when `CHAT_ENABLED` is active):** Private one-to-one and mandatory General Chat messages, uploaded attachments (JPEG EXIF/location metadata is automatically stripped before saving), chat preferences (profile ring, blocked users, game username visibility), copied case snapshots triggered strictly by user reports or our local text-only auto-filter, sanctions, and contentless audit logs.
- **Site (Google) Member Warning & Sanction Records:** Official and verbal warnings issued by authorized staff to direct Google site members (rule code, penalty points/tier, staff reason, applied chat mute / 7-day account suspension / permanent ban, and one-way `googleSub` hash for permanent bans), staff-only evidence images (`warnings/evidence/` — never shown to members), and contentless audit entries.
- **Session, Cookie & Browser Storage Data:** Strictly necessary session cookie (`piyade.sid`), 90-day rotating "remember me" cookie (`pw_remember`) for Google site members (only validator SHA-256 digest and device label stored server-side; up to 5 devices), language cookie (`lang`), and UI preferences (`localStorage` / `sessionStorage`). See our [Cookie Policy](/en/yasal/cerez-politikasi).
- **Transaction Security & Error Logs:** Volatile in-memory (RAM-only) IP counters for rate limiting (never written to disk) and sanitized technical error logs with secrets/tokens masked.
- **KVKK Requests & Abuse Reports:** Contact details, descriptions, evidence images, and tracking codes submitted through the [KVKK Request Form](/en/yasal/kvkk-basvuru) or [Abuse Reporting System](/en/bildir).
- **Memories Section (Homepage Media Belt):** In-game or permitted photos and short silent videos publicly displayed on the homepage and uploaded exclusively by authorized staff (Developer/Management; stored under `gallery/files/` with JPEG EXIF metadata stripped). Images featuring identifiable real faces or minors require explicit consent, and removal can be requested at any time via the [KVKK Request Form](/en/yasal/kvkk-basvuru).
- **Invite Page Source Counter (`/davet`, `/davet/git`) — No Personal Data:** Stores only aggregate daily view and click counts per source code (`invite-stats.json`, excluding bot/preview requests); no IP address, cookie, or user ID is stored, and no cookie is written to anonymous visitors. Rate limiting (60 req/min) is kept strictly in RAM and cleared every minute.
- **Homepage "Our Videos" Thumbnails:** When the video list (`content/videos.json`) is populated, video thumbnails load directly from Google/YouTube servers (`i.ytimg.com`), transmitting the visitor's IP address to Google/YouTube (no YouTube iframe/player or third-party cookies/scripts are used).
- **Pi_COİN Virtual Economy, Fictional Stock Market & Chance Games Data (Bot + Website `/borsa`, when `ECONOMY_ENABLED` is active):** Non-monetary virtual point (**Pi_COİN**) wallet balance, fictional 24-asset trading/order/portfolio activity, 9 virtual-point chance game sessions and Provably Fair verification records, only an optional user-set personal daily net loss limit preference (off by default), leaderboard privacy setting (Item F), and website first-use rules acceptance record (`economy-ui/terms-acceptance.json`). **Real money, payment cards, bank accounts, or cash transactions are NEVER processed.** Details are in the [Virtual Economy & Market Rules](/en/yasal/ekonomi-kurallari).

## 3. Purposes of Processing

- Operating community membership (Discord or Google site membership), verifying game registrations, protecting Roblox account uniqueness, auditing registration edits, and synchronizing Discord server roles,
- Maintaining server and community safety (profanity/slang moderation, warning and disciplinary workflows, abuse, copyright/DMCA, and unlawful content report reviews),
- Providing game activity roles, monthly game/voice statistics, automatic voice channel transfers, and daily private voice rooms,
- Providing the optional Piyade AI chat assistant subject to first-use consent and safety limits,
- Operating website General Chat and private one-to-one chat, file attachments, and safety protections (including the 24-hour new-member file/link restriction),
- Operating the non-monetary Pi_COİN virtual community economy, fictional stock market simulation, optional personal limit preference, and optional leaderboard visibility,
- Protecting sessions, CSRF integrity, theft-detecting remember tokens, and mitigating spam/automated abuse,
- Fulfilling KVKK Article 11 data subject requests within statutory deadlines and complying with binding legal obligations from competent public authorities.

## 4. Legal Bases for Processing (KVKK Article 5)

> **Note:** The KVKK Article 5 legal basis mappings below are draft classifications; **legal review required** before production sign-off.

| Processing Activity | Proposed KVKK Article 5 Legal Basis | Status |
| --- | --- | --- |
| Discord/Google OAuth login, session & `pw_remember` management, strictly necessary cookies | Art. 5/2-(c) Performance of contract/service & Art. 5/2-(f) Legitimate interest | *Legal review required* |
| Game-based registration, Roblox verification, language preference, and community profile management | Art. 5/2-(c) Performance of service | *Legal review required* |
| Discord game activity, voice durations, auto voice transfer, and daily private rooms | Art. 5/2-(c) Performance of service / Art. 5/2-(f) Legitimate interest (tracking opt-out available) | *Legal review required* |
| Pi_COİN virtual wallet, fictional market trades, chance game sessions, and optional personal limit preference (when `ECONOMY_ENABLED` is active) | Art. 5/2-(c) Performance of community entertainment service / Art. 5/2-(f) Legitimate interest in game integrity & abuse prevention | *Legal review required* |
| Local & AI profanity/slang filter, warning/disciplinary records, and staff audit logs | Art. 5/2-(f) Legitimate interest in community safety / KVKK Art. 9 assessment for cross-border AI layer | *Legal review required* |
| Rate limiting (RAM IP), CSRF, and security error logs | Art. 5/2-(ç) Legal obligation & Art. 5/2-(f) Legitimate interest | *Legal review required* |
| Handling KVKK applications and abuse/DMCA reports | Art. 5/2-(ç) Legal obligation & Art. 5/2-(e) Establishment/protection of rights | *Legal review required* |
| Chat moderation case review (Item A), chat game username visibility (Item B), cross-border transfers (Item C), sending Piyade AI messages to Google Gemini (Item D), sharing Google application details with Discord staff (Item E), and nickname visibility on the Pi_COİN leaderboard (Item F) | Art. 5/1 Explicit consent (and/or Art. 9 cross-border transfer safeguard) | *Legal review required* |

## 5. Data Transfers, International Transfers & Discord's Controllership

We never sell your data or share it with advertisers. Strictly necessary technical transfers occur with:

- **Cloud Hosting Provider (Railway):** Web application, Discord bot, persistent disk volume, and technical error logs may reside on servers located abroad.
- **Discord (Discord Inc.):** OAuth2 authentication, server/channel/thread/role operations, and avatar/server icon delivery (`cdn.discordapp.com`). **Discord's Independent Controllership:** All server messages, private rooms, registration threads, Piyade AI private threads, and log channels reside on Discord's platform, where Discord acts as an independent data controller under its own privacy policy.
- **Google (Google LLC):**
  - "Continue with Google" OpenID Connect authentication (`oauth2.googleapis.com` / JWKS), web font delivery (`fonts.googleapis.com` / `fonts.gstatic.com`), and YouTube video thumbnail delivery when the homepage "Our Videos" list is populated (`i.ytimg.com` — IP address transmitted; no iframe/cookies),
  - **Google Gemini AI Service (`generativelanguage.googleapis.com`):** (1) Up to the first 800 characters of cleaned server messages passing the local filter in the optional Layer-2 profanity detector (without user ID), and (2) user messages (and image prompts if enabled by staff) in optional **Piyade AI** private threads are transferred to Google servers that may be located abroad.
- **Roblox (Roblox Corporation):** Public API queries (`users.roblox.com`, `friends.roblox.com`, `thumbnails.roblox.com` / `rbxcdn.com`) for account verification and avatar delivery (no Roblox login or cookies).
- **Competent Public Authorities:** Solely where strictly required by lawful official order.

Cross-border transfer safeguards under KVKK Article 9 are presented separately in the [Explicit Consent Notice](/en/yasal/acik-riza) (Item C and Item D) *(legal review required)*.

## 6. Dedicated Disclosure for Piyade AI (AI Chat Assistant)

- **Data Processed & Transmitted:** Text messages you send in your private Piyade AI Discord thread (up to 2,000 characters, plus up to the last 24 messages / 36,000-character context) and — if enabled by staff (disabled by default) — image prompts are sent to the **Google Gemini API** to generate replies. Disciplinary/warning, color, and bot roles are never sent to the model.
- **Visibility:** Private threads are hidden from regular members; **however, due to Discord's permission model, server administrators and authorized staff roles can view private threads**.
- **Not Stored vs. Stored by Bot:** The bot **NEVER stores chat contents or generated images** in its database or on disk. Only thread metadata (`threadId`, `ownerId`, timestamps, message count), first-use consent (`version`, `at`), abuse counter and temporary/permanent Piyade AI ban (`bans`), and identity-free daily counters (`dailyCounters`) are stored.
- **Deletion:** Use the **"End Chat" ("Sohbeti Bitir")** button anytime to delete your thread immediately; threads also auto-archive after 24 hours and are **automatically deleted by the bot after 7 days of inactivity**.
- **Safety & Disclaimers:** Piyade AI is for users aged **13+** (13–17 with parental/guardian consent) and requires explicit first-use consent. Self-harm or crisis expressions trigger a supportive safety response and helpline guidance. **AI can make mistakes; outputs are NOT medical/health, legal, or financial advice.** Never share passwords, IDs, card numbers, addresses, or secret tokens in chat.

## 7. Retention Periods and Destruction

| Data Category | Retention Period | Deletion Method |
| --- | --- | --- |
| Session file (`piyade.sid` / `sessions.json`) | 24 hours | Auto-deleted on expiry or logout |
| Remember-me tokens (`pw_remember` / `remember-tokens.json`) | 90 days (rolling on use) | Immediately deleted on logout, Profile → My Sessions revocation, theft detection, or account deletion |
| Google direct site member record (`members/members.json`) & temporary delivery outbox (`members/outbox.jsonl`) | Member record for duration of membership; delivery outbox max **24 hours** | Outbox entry removed upon delivery; immediately purged via Profile or Application Status → **Delete Account** (removes member, chat profile, own messages/unpreserved files, blocklist entries, and Roblox claim; leaves only an identity-free `account_deleted` audit entry) |
| Bot-side Google site application records (`database.json`) | Pending applications max **30 days** (auto-expire); decided records deleted **30 days after decision** | Automatic permanent deletion by hourly maintenance job (Roblox claim released upon withdrawal, rejection, or expiry) |
| Discord bot registrations, Roblox claims & language prefs (`database.json`) | Duration of membership (retry drafts in RAM **10 min**; Roblox avatar cache in RAM **6 hrs**) | Cleared via `/dil-sifirla`, `/kayit-sifirla`, `/veri-sifirla`, or KVKK erasure request |
| Profanity/slang detector texts & counters | Message text **not stored** in bot DB (RAM AI cache max 500 entries); `profanityStats` counter kept for server record lifetime | Flagged copies in Discord profanity log channel follow server/Discord retention and KVKK review |
| Monthly game & voice duration (Bot: `activityStats`, `activityVoice`) | **Current calendar month only** (decision trace in RAM **30 min**; mobile `/oyun` roles until **00:00 TRT**) | Automatic reset on 1st of month (TRT); immediately purged on `/aktivitem` opt-out or leaving the server |
| Daily Private Rooms (Bot: `privateRooms`) | Max 1 day (until **03:00 TRT**); requests **15 min**, lobby prompt **10 min** | Auto-deleted daily at 03:00 TRT (or immediately when owner leaves) |
| Discord bot warnings, evidence & staff logs (`warnings`, `WARNING_LOG`, `REGISTRATION_EDIT_LOG`) | Points/roles reset after **30 days** without new warnings (`@Askıda` **7 days**); historical log/archive kept until removal or `/veri-sifirla` | 30-day auto-amnesty, `/uyari-iptal`, `/veri-sifirla`, or KVKK review/erasure |
| Piyade AI chat content & generated images | **Not stored by bot (0 days)** | Generated images discarded from RAM immediately; Discord private thread deleted anytime via **"End Chat"** or automatically after **7 days** of inactivity |
| Piyade AI metadata, consent, bans & identity-free daily counters | Thread metadata until deleted (max 7 days inactive); daily counters reset at **00:00 TRT**; consent/abuse records kept for safety and proof of consent | Thread metadata cleared on deletion; temp ban expires after 60 min; erasure/withdrawal available via KVKK form |
| Website chat messages and attachments | Up to **30 days** | Daily permanent cleanup at 03:00 TRT |
| Closed site moderation case snapshots & evidence | Within **7 days** after closure (open cases max **90 days**) | Automatic permanent purge (preserved until retention expiry even if account is deleted) |
| Website chat sanction records & contentless audit logs | **1 year** | Scheduled expiry cleanup |
| Site (Google) member warning records & contentless audit log (`warnings/`) | **12 months** (365 days) after expiry, 30-day amnesty, or cancellation | Daily scheduled permanent purge; upon account deletion, personal links are immediately removed leaving only an identity-free audit line |
| Site (Google) member warning evidence files (`warnings/evidence/`) | Maximum **6 months** (180 days) | Daily scheduled deletion from disk (immediately deleted upon account deletion; never shown to members) |
| KVKK application records & audit log | **{{KVKK_RETENTION_DAYS}} days** (~{{KVKK_RETENTION_YEARS}} yrs) | Secure deletion upon expiry |
| Abuse/DMCA report records & evidence images | **{{REPORT_RETENTION_DAYS}} days** | Secure deletion upon expiry |
| Memories section media files (`gallery/files/`) & contentless audit log (`gallery/audit.jsonl`) | Media kept until removed by management; audit log **1 year** | Permanently deleted from disk immediately upon staff removal or approved KVKK removal request |
| Invite page anonymous source counters (`invite-stats.json` — no personal data) | Up to **400 days** (rate limit in RAM **1 min**) | Daily buckets older than 400 days are automatically pruned; RAM rate-limit map clears every minute |
| Pi_COİN virtual economy ledger, daily PnL, equity curve & web rules acceptance (Bot + `economy-ui/terms-acceptance.json`) | Ledger **12 months**, daily PnL summaries **400 days**, equity curve **90 days**, web rules acceptance for duration of membership | Expired entries are automatically purged; upon Google account deletion, the bot economy account is anonymized (`deleted`) and the website rules acceptance record is immediately deleted |

## 8. Minors and Children's Privacy

- **Children under 13 years of age may NOT use** this website, the Discord community bot, or **Piyade AI**; any data identified as belonging to a child under 13 will be deleted immediately.
- Users aged **13 to 17** declare that they have obtained **parental or legal guardian consent** when registering and using services including Piyade AI.
- Parents or guardians may request review or deletion of a minor's data at any time via the [KVKK Request Form](/en/yasal/kvkk-basvuru) or `{{LEGAL_EMAIL}}`.

## 9. Your Rights Under KVKK Article 11 and How to Apply

Under Article 11 of KVKK, you may request to:

1. Learn whether your personal data is processed and request information if so,
2. Learn the purpose of processing and whether data is used accordingly,
3. Know domestic or international third parties to whom data is transferred,
4. Request rectification of incomplete or inaccurate data,
5. Request erasure or destruction under KVKK Article 7,
6. Request notification of rectification/erasure to third-party recipients,
7. Object to adverse outcomes resulting exclusively from automated analysis,
8. Claim compensation for damages caused by unlawful processing.

**Submission Channels:**
- Online form: [KVKK Request Form](/en/yasal/kvkk-basvuru) (generates a tracking code verifiable on the [status lookup page](/en/yasal/kvkk-basvuru/sorgula)),
- Email / KEP: `{{LEGAL_EMAIL}}` (KEP if applicable: `{{LEGAL_KEP}}`),
- Postal address: `{{LEGAL_ADDRESS}}`.

Applications are answered free of charge as soon as possible and **within {{KVKK_RESPONSE_DEADLINE_DAYS}} days at the latest**. Additional verification details may be requested to protect your privacy.
