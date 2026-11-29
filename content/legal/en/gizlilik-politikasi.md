---
title: Privacy Policy
version: 1.3
lastUpdated: 2026-11-29
---

# Privacy Policy (Website & Discord Bot)

This Privacy Policy explains how the **Piyade World (Piyade Dünyası)** web portal ({{SITE_URL}}) and its connected Discord community bot collect, use, protect, and delete personal data.

## 1. Scope and Controller

This policy applies to both the website and the connected Discord bot. Data Controller: **{{LEGAL_CONTROLLER_NAME}}** | Email: `{{LEGAL_EMAIL}}` | Address: `{{LEGAL_ADDRESS}}`.

## 2. Website and Bot Data Flow

Our website runs on a **"thin client"** architecture:

1. **Discord OAuth2 Login:** Requests `identify` scope only (we do not request your Discord email). Your session stores Discord ID, username, display name, avatar URL, and server role levels, synced fresh from the Bot API every 60 seconds.
2. **Discord Bot REST API:** Your registration data (name/nickname, gender, game usernames, Roblox verification), disciplinary history, monthly game activity, and member directory are retrieved over an authenticated server-to-server connection.
3. **Monthly Game Activity & Privacy Opt-Out:** Only current-month play duration is summed and reset on the 1st of every month. Members who disable tracking (`tracking: false`) in Discord are never counted or displayed.
4. **Google Sign-In, Direct Site Membership & Warning History:** Users without Discord may sign in with Google OpenID Connect (`sub`, email, name — Google profile photos are never stored), use the optional "remember me" cookie (`pw_remember`, max 5 devices), optionally display game usernames on their chat profile card, and are subject to site member disciplinary rules. Warning records and contentless audit entries are retained for **12 months** (365 days) after expiry/amnesty/cancellation, and staff-only evidence files are retained for at most **6 months** (180 days) before automatic daily deletion. Deleting your account immediately removes personal warning links and evidence files, leaving only an identity-free audit line.
5. **Our Servers Showcase (`/sunucular`):** This section processes no personal data; it only queries Discord's publicly accessible invite endpoints for server names, icons/banners, and member/online counts. Server images are loaded directly from Discord's CDN (`cdn.discordapp.com`), and "Go to server" links take you to Discord. Server names, descriptions, and tags displayed on cards are third-party content controlled by the respective server owners.
6. **Memories Section (Homepage & `/anilar/*`):** A public photo and silent short-video strip displayed on the homepage for all visitors (including logged-out visitors). Only authorized staff freshly verified via Bot API (Developer and Management roles) may upload or remove items; EXIF location/camera metadata is stripped from uploaded images before saving. Staff only publish in-game captures or permitted visuals (explicit consent is required for identifiable real faces or minors). Published memories remain until removed by management; you may request removal of any image or clip at any time via the [KVKK Request Form](/en/yasal/kvkk-basvuru).

## 3. Chat Privacy (`CHAT_ENABLED`: General Chat Group & Private DMs)

- **General Chat Group (Shared Room):** All registered Discord and site members with chat access are automatic members of the mandatory **General Chat** group. Messages posted there are visible to all chat members; only env-configured group admins may delete rule-breaking group messages (logged without message content in the audit log). Group admins gain zero special access to private DMs.
- **No Routine DM Monitoring:** Moderators have no technical endpoint to browse all private chats or search conversations by username.
- **Profile Info Card & Game Usernames:** Clicking a member's profile opens their info card showing game usernames only if their privacy toggle is enabled; hidden game usernames are never transmitted by the server.
- **30-Day Automatic Deletion:** Both General Chat and private DM messages and attachments are deleted permanently after 30 days by a daily scheduled job (03:00 TRT).
- **EXIF Stripping:** Location and camera metadata (APP1 / APP13) in uploaded JPEG images is stripped automatically before writing to disk.
- **Local Text-Only Auto-Filter:** Scans text only for severe safety patterns, never blocks messages, and never scans images or videos.
- **Case Snapshots:** Copied strictly on user report or auto-flag and purged within 7 days of closure (max 90 days open). Sanction and contentless audit logs are retained for 1 year.

## 4. Storage on Disk Volume vs. Memory

- **Persistent Volume (`RAILWAY_VOLUME_MOUNT_PATH`):** Sessions (`sessions/`), Google member accounts (`members/`), site member warning records and staff-only evidence (`warnings/`), chat and moderation files (`chat/`), Memories gallery media and contentless audit log (`gallery/`), KVKK applications (`legal/`), and abuse reports/evidence (`reports/`). Chat attachments, warning evidence, and report evidence are NEVER placed in public static directories and require server-side authorization.
- **In-Memory Only (RAM):** Rate limiter IP/user counters and short-lived API caches (60s–5m) stay strictly in volatile RAM and are never written to disk.
- **Error Logs:** Record only HTTP method, path, 8-char error code, and masked stack traces; secrets, session cookies, and chat message contents are never logged.

## 5. Cookies and Browser Storage

We do not use advertising or cross-site tracking cookies. See the exact list of strictly necessary cookies and browser storage keys in our [Cookie Policy](/en/yasal/cerez-politikasi).

## 6. Security Measures

- HTTPS enforcement and strict Helmet Content-Security-Policy headers,
- `HttpOnly`, `Secure` (in production), `SameSite=Lax` session cookies,
- Session-bound CSRF tokens, single-use idempotency keys, honeypot traps, and rate limiting,
- Strict magic-byte file verification and randomized filenames,
- Fresh uncached Bot API role checks and conflict-of-interest enforcement on all staff actions.

## 7. Age Limits, Rights, and Contact

Users under 13 may not use the service; users aged 13–17 require parental/guardian permission. Submit data rights inquiries via the [KVKK Request Form](/en/yasal/kvkk-basvuru) or `{{LEGAL_EMAIL}}`, and report abuse or violations via [Report Abuse](/en/bildir).
