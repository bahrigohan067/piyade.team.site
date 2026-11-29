---
title: KVKK Privacy Notice
version: 1.3
lastUpdated: 2026-11-29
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

For Discord members, the website fetches membership and game data on demand from the connected Discord bot's internal REST API. For users who register directly without Discord via "Continue with Google", site member records are persisted atomically on the server volume (`members/`). Based on our actual codebase data flow, we process:

- **Discord Identity & Session Data:** Discord user ID, username, display name, avatar URL, and server role/level information obtained via Discord OAuth2 (`identify` scope only — email is NOT requested). OAuth access tokens are never stored in session or exposed to the browser.
- **Google Sign-In & Direct Site Membership Data:** Unique Google subject identifier (`sub`), verified email address, and Google account name obtained via Google OpenID Connect (`openid email profile` with PKCE S256 and JWKS signature verification); age group, nickname, chosen games and game usernames (plus verified Roblox ID/avatar if selected), separate consent records, and privacy settings declared during signup. **Your email address and Google name are never shown to other users anywhere, and your Google profile photo (`picture`) is never stored.** You may optionally link your Google login permanently to an existing Discord account.
- **Community Registration & Game Profile Data (Bot API):** The name/nickname, gender selection, chosen games and game usernames (Roblox, CS2, Zula, Minecraft), Roblox ID/username/avatar, and disciplinary warning history maintained via the bot. Game usernames are shown on your chat profile only when your explicit consent and privacy switch are enabled.
- **Monthly Game Activity Data (Bot API):** For registered Discord members who keep activity tracking enabled, cumulative play duration for the current calendar month only (automatically reset on the 1st of each month; no historical timeline is stored). Members with `tracking: false` are neither tracked nor displayed anywhere.
- **General Chat, Private Chat & Moderation Data (when `CHAT_ENABLED` is active):** Private one-to-one and mandatory General Chat messages, uploaded attachments (JPEG EXIF/location metadata is automatically stripped before saving), chat preferences (profile ring, blocked users, game username visibility), copied case snapshots triggered strictly by user reports or our local text-only auto-filter, sanctions, and contentless audit logs.
- **Site (Google) Member Warning & Sanction Records:** Official and verbal warnings issued by authorized staff to direct Google site members (rule code, penalty points/tier, staff reason, applied chat mute / 7-day account suspension / permanent ban, and one-way `googleSub` hash for permanent bans), staff-only evidence images (`warnings/evidence/` — never shown to members), and contentless audit entries.
- **Session, Cookie & Browser Storage Data:** Strictly necessary session cookie (`piyade.sid`), 90-day rotating "remember me" cookie (`pw_remember`) for Google site members (only validator SHA-256 digest and device label stored server-side; up to 5 devices), language cookie (`lang`), and UI preferences (`localStorage` / `sessionStorage`). See our [Cookie Policy](/en/yasal/cerez-politikasi).
- **Transaction Security & Error Logs:** Volatile in-memory (RAM-only) IP counters for rate limiting (never written to disk) and sanitized technical error logs with secrets/tokens masked.
- **KVKK Requests & Abuse Reports:** Contact details, descriptions, evidence images, and tracking codes submitted through the [KVKK Request Form](/en/yasal/kvkk-basvuru) or [Abuse Reporting System](/en/bildir).
- **Memories Section (Homepage Media Belt):** In-game or permitted photos and short silent videos publicly displayed on the homepage and uploaded exclusively by authorized staff (Developer/Management; stored under `gallery/files/` with JPEG EXIF metadata stripped). Images featuring identifiable real faces or minors require explicit consent, and removal can be requested at any time via the [KVKK Request Form](/en/yasal/kvkk-basvuru).

## 3. Purposes of Processing

- Operating community membership (Discord or Google site membership), verifying game registrations, protecting Roblox account uniqueness, and synchronizing Discord server roles,
- Operating private one-to-one chat, file attachments, and safety protections (including the 24-hour new-member file/link restriction),
- Enforcing community rules and reviewing abuse, copyright/DMCA, and unlawful content reports,
- Protecting sessions, CSRF integrity, theft-detecting remember tokens, and mitigating spam/automated abuse,
- Fulfilling KVKK Article 11 data subject requests within statutory deadlines,
- Complying with binding legal obligations from competent public authorities.

## 4. Legal Bases for Processing (KVKK Article 5)

> **Note:** The KVKK Article 5 legal basis mappings below are draft classifications; **legal review required** before production sign-off.

| Processing Activity | Proposed KVKK Article 5 Legal Basis | Status |
| --- | --- | --- |
| Discord/Google OAuth login, session & `pw_remember` management, strictly necessary cookies | Art. 5/2-(c) Performance of contract/service & Art. 5/2-(f) Legitimate interest | *Legal review required* |
| Game-based registration and community profile management | Art. 5/2-(c) Performance of service | *Legal review required* |
| Rate limiting (RAM IP), CSRF, and security error logs | Art. 5/2-(ç) Legal obligation & Art. 5/2-(f) Legitimate interest | *Legal review required* |
| Handling KVKK applications and abuse/DMCA reports | Art. 5/2-(ç) Legal obligation & Art. 5/2-(e) Establishment/protection of rights | *Legal review required* |
| Chat moderation case review (Item A), chat game username visibility (Item B), and cross-border transfers (Item C) | Art. 5/1 Explicit consent (and/or Art. 9 cross-border transfer safeguard) | *Legal review required* |

## 5. Data Transfers and International Transfers

We never sell your data or share it with advertisers. Strictly necessary technical transfers occur with:

- **Cloud Hosting Provider (Railway):** Web application, persistent disk volume, and technical error logs may reside on servers located abroad.
- **Discord (Discord Inc.):** OAuth2 authentication, server role checks, and avatar delivery (`cdn.discordapp.com`).
- **Google (Google LLC):** "Continue with Google" OpenID Connect authentication (`oauth2.googleapis.com` / JWKS) and web font delivery (`fonts.googleapis.com` / `fonts.gstatic.com`).
- **Roblox (Roblox Corporation):** Roblox account verification during registration and avatar delivery (`rbxcdn.com`).
- **Competent Public Authorities:** Solely where strictly required by lawful official order.

Cross-border transfer safeguards under KVKK Article 9 are presented separately in the [Explicit Consent Notice](/en/yasal/acik-riza) *(legal review required)*.

## 6. Retention Periods and Destruction

| Data Category | Retention Period | Deletion Method |
| --- | --- | --- |
| Session file (`piyade.sid` / `sessions.json`) | 24 hours | Auto-deleted on expiry or logout |
| Remember-me tokens (`pw_remember` / `remember-tokens.json`) | 90 days (rolling on use) | Immediately deleted on logout, Profile → My Sessions revocation, theft detection, or account deletion |
| Google direct site member record (`members/members.json`) | Duration of membership | Immediately purged via Profile → **Delete Account** (removes member, chat profile, own messages/unpreserved files, blocklist entries, and Roblox claim; leaves only an identity-free `account_deleted` audit entry) |
| Chat messages and attachments | Up to **30 days** | Daily permanent cleanup at 03:00 TRT |
| Closed moderation case snapshots & evidence | Within **7 days** after closure | Automatic permanent purge (preserved until retention expiry even if account is deleted) |
| Open moderation cases | Maximum **90 days** | Automatic closure and snapshot purge |
| Chat sanction records & contentless audit logs | **1 year** | Scheduled expiry cleanup |
| Site (Google) member warning records & contentless audit log (`warnings/`) | **12 months** (365 days) after expiry, 30-day amnesty, or cancellation | Daily scheduled permanent purge; upon account deletion, personal links are immediately removed leaving only an identity-free audit line |
| Site (Google) member warning evidence files (`warnings/evidence/`) | Maximum **6 months** (180 days) | Daily scheduled deletion from disk (immediately deleted upon account deletion; never shown to members) |
| Monthly game activity duration (Bot API) | Current calendar month only | Automatic reset on 1st of month (TRT) |
| KVKK application records & audit log | **{{KVKK_RETENTION_DAYS}} days** (~{{KVKK_RETENTION_YEARS}} yrs) | Secure deletion upon expiry |
| Abuse/DMCA report records & evidence images | **{{REPORT_RETENTION_DAYS}} days** | Secure deletion upon expiry |
| Memories section media files (`gallery/files/`) & contentless audit log (`gallery/audit.jsonl`) | Media kept until removed by management; audit log **1 year** | Permanently deleted from disk immediately upon staff removal or approved KVKK removal request |

## 7. Minors and Children's Privacy

- **Children under 13 years of age may NOT use** this website or connected community services; any data identified as belonging to a child under 13 will be deleted immediately.
- Users aged **13 to 17** declare that they have obtained **parental or legal guardian consent** when registering and using the service.
- Parents or guardians may request review or deletion of a minor's data at any time via the [KVKK Request Form](/en/yasal/kvkk-basvuru) or `{{LEGAL_EMAIL}}`.

## 8. Your Rights Under KVKK Article 11 and How to Apply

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
