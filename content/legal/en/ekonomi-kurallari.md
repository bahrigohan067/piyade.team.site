---
title: Pi_COİN Economy, Fictional Market & Chance Games Rules
version: 1.2
lastUpdated: 2026-12-09
---

# Pi_COİN Economy, Fictional Market & Chance Games Rules

This document sets out the rules and responsible gaming principles for the **Pi_COİN** virtual economy, fictional stock market, and chance games offered on **Piyade World (Piyade Dünyası)** (`/borsa`) and its connected Discord bot.

## 1. What Is Pi_COİN? (Closed-Loop Virtual Game Currency)

- **Pi_COİN** ("Piyade COİN") is a closed-loop **virtual game currency** created exclusively for entertainment and community engagement inside Piyade World.
- **No Real-World Value:** Pi_COİN has zero monetary, commercial, or real-world value. It **cannot be converted, withdrawn, sold, or redeemed** for real money, Robux, gift cards, accounts, or anything of value.
- **Not a Real Cryptocurrency:** Pi_COİN is NOT a cryptocurrency, blockchain token, or financial instrument, and has **no affiliation whatsoever with the "Pi Network" cryptocurrency** or any financial institution.

## 2. Fictional Market Notice (Not Investment Advice)

- All 24 market assets (`PYDH`, `TACM`, `BCNG`, and other fictional community assets) run inside an **autonomous fictional game simulation**.
- Price ticks, headlines, dividends, and the Fear-Greed mood gauge are purely in-game virtual mechanics; they **do not reflect real financial markets and are NOT investment advice**.
- Trades carry a `0.5%` (min `1 Pi`) virtual fee, and profitable sales incur a `2%` virtual realized-profit tax. Extreme price swings may trigger an automatic 2-minute circuit-breaker halt.

## 3. Strictly Prohibited Conduct

The following behaviors are strictly prohibited:

1. **Real-Money / External Value Trading:** Buying, selling, or trading Pi_COİN for real money, Robux, accounts, Nitro, gift cards, or any external item of value.
2. **Multi-Accounting (Alts):** Using multiple Discord or Google accounts to farm daily rewards, help packages, free wheel spins, or lottery tickets, or funneling balances to a main account.
3. **Account Draining & Collusive Transfers:** Using transfers, duels, or other features to systematically drain or funnel balances.
4. **Automation & Exploits:** Using scripts, macros, auto-clickers, or API automation to gain an unfair advantage.
5. **Bug Exploitation:** Exploiting software bugs to inflate balances instead of reporting them to staff.

## 4. Sanctions & Appeals

Violations may result in audited administrative actions by authorized Developers, including:

- Virtual balance adjustment or reset,
- Temporary economy account freeze or permanent economy ban,
- Disciplinary warnings under the community's existing warning system.

If you believe an action was taken in error, you may appeal via [Report Abuse](/en/bildir), the [KVKK Request Form](/en/yasal/kvkk-basvuru), or `{{LEGAL_EMAIL}}`.

## 5. Chance Games, Target RTP & Provable Fairness

- **9 Games & Target Theoretical Return-to-Player (RTP):**
  - Coin Flip (`95%`), Piyade Slots (`93%`), Blackjack (`94–96%`), Crown Rocket (`95%`), Mines (`95%`), Crown Wheel (`92%` + free daily spin), Weekly Lottery (`85%` pool payout), Duel (`95%`, `5%` treasury fee), Piyade Scratch (`91%`, fixed `25 / 50 / 100 / 250 Pi` tickets with Royal Multiplier).
- **Server Authority & Provably Fair Proofs:** All outcomes are generated exclusively on the server using cryptographic **HMAC-SHA256**; the browser never generates outcomes. After each settled round, open the "Proof" modal to verify `commitHash`, `serverSeed`, and `nonce`.
- **Crown Rocket Latency Notice:** Crown Rocket resolves strictly on the server clock with **no latency compensation**; setting an auto-cashout target is recommended to avoid network delay surprises.
- **Platform Integrity:** Active sessions continue on the platform where they started (Site or Discord) and may be safely auto-resolved from the other platform if needed.

## 6. Bet-Up-To-Balance, Bankruptcy Rule, Age Eligibility & Leaderboard Privacy

- **Entertainment Only:** Pi_COİN and all connected market/game features exist strictly for community entertainment and carry no real-world monetary value, prize redemption, or financial return.
- **Age Eligibility & Role Gate:** The platform is for users aged **13 and older**; users aged **13–17** require parental/guardian permission. Because chance games may include adult-oriented mechanics, community staff may optionally restrict game access via a dedicated role gate (`ECONOMY_GAMES_REQUIRE_ROLE_ID`). New members cannot send member-to-member transfers during their first 24 hours.
- **Bet-Up-To-Balance & Bankruptcy Rule:** Chance games have no mandatory break, cooling-off lock, or `25%` stake cap — you may wager up to your available wallet balance (Scratch tickets use fixed `25 / 50 / 100 / 250 Pi` tiers and Weekly Lottery tickets cost `100 Pi`). When your wallet balance falls below a game's minimum stake (`10 Pi` generally, `25 Pi` for Scratch, `100 Pi` for Lottery), your account enters **bankruptcy** and cannot place new paid wagers until you rebuild balance.
- **Ways to Recover From Bankruptcy:** You can rebuild virtual balance anytime via **Daily Salary** (`1,000 Pi` base + streak bonus), the **Help Package** (`500 Pi` every 24h when net worth is below `200 Pi`), the **Free Daily Wheel** (`50–500 Pi`), or by **selling fictional holdings in your Portfolio**.
- **Optional Personal Daily Limit:** When enabled in server configuration (`ECONOMY_SELF_LIMIT_ENABLED`), you may optionally set, adjust, or **immediately remove** a personal daily net loss limit under Games → **My Game Settings** (or `/pi limit` on Discord). It is disabled by default with zero waiting period.
- **Payout Cap & Duel Anti-Abuse:** To protect virtual supply integrity, maximum single-round payouts are capped at `5,000,000 Pi` generally and `100,000 Pi` for Piyade Scratch. To prevent account draining and collusion, duels are limited to `30` per user per day and a `100,000 Pi` daily net flow cap between any pair of accounts.
- **Leaderboard & Privacy:** Rankings are strictly by **Net Worth** — **there is NO gambling winnings leaderboard**. Management/Developer accounts are excluded from titles and rewards. Toggling "Hide me on leaderboard" under Wallet → Account Settings immediately replaces your name with `Anonymous #N`.

For personal data and retention details, see our [Privacy Policy](/en/yasal/gizlilik-politikasi) and [KVKK Privacy Notice](/en/yasal/kvkk-aydinlatma).
