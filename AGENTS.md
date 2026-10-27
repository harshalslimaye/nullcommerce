# AGENTS.md

Guidance for coding agents (and humans) working in this repository.

## What Null Commerce is

Null Commerce helps online store owners see their store the way their shoppers do, and find out why people leave without buying. It sends fictional shoppers through a merchant's real store and reports which products they nearly bought, why they didn't, and what the merchant could fix.

### How it works

1. **Scan the store.** The merchant enters their store's address. The platform reads the store to understand what it sells, at what prices, how it presents itself, and who it's likely to appeal to.
2. **Choose the shopper mix.** The platform suggests which kinds of shoppers to simulate: ages, life stages, budgets, and reasons for buying (gift, replacement, upgrade, treat). The merchant can adjust the mix.
3. **Create simulated shoppers.** Each fictional shopper gets a background, a budget, a device, and a concrete mission, e.g. "a gift for my sister's birthday next week, under a set amount, shopping on a phone".
4. **Send them through the store.** Each shopper browses the real store the way a person would: searching, filtering, comparing products, reading pages. Each one stops at the point of deciding whether to buy.
5. **Report what they ran into.** Every shopper reports:
   - products they considered but rejected, and why
   - information they couldn't find
   - prices that didn't feel worth it
   - pages that were hard to navigate, search or filter

   Each finding points to the page where it happened and, where it applies, says what would have changed the shopper's mind.

### What merchants get

- **Product-level reasons for rejection**, not just a conversion number.
- **Fixable problems kept apart from simple mismatches.** A missing size chart is fixable; a shopper who wanted something else is not.
- **Evidence for every finding**, tied to the pages actually visited.
- **Honest counts**, e.g. "4 of 10 simulated shoppers…".

## Hard rules

These are product requirements, not nice-to-haves. Enforce them in code (browser layer, job runner, API), never only in model prompts.

- **Never transact.** Simulated shoppers must never place orders, enter payment details, create accounts, log in, subscribe, or submit any form that changes store state. Checkout, payment, account and sign-up flows must be blocked at the browser/network layer.
- **Authorised stores only.** Only run against stores the merchant owns or is authorised to test. Verify ownership before any run.
- **Respect automated-visitor rules.** Honour `robots.txt` and the store's rules for bots, and rate-limit requests.
- **Honest reporting.** Results are counts of simulated shoppers ("4 of 10 simulated shoppers…"). Never present them as real-customer percentages, predicted conversion rates, or guaranteed sales impact. Phrase recommendations as things to test, not promises. This applies to UI copy, reports, exports and model output alike.
- **Evidence or it didn't happen.** Every finding must reference the page(s) it came from. Drop or flag findings that have no supporting evidence.

## Git and commits

- **Never commit changes directly.** No coding agent may run `git commit` (or otherwise create commits, amend, or push) on its own. Leave changes in the working tree.
- **Manual review comes first.** The user reviews all changes by hand before every commit, and makes the commit themselves (or explicitly asks for it after review).

## Project status

The repository is only scaffolded: a title-only `README.md` and a `.gitignore`. There is no source code, package manifest, build tooling, test framework or linter yet.

The `.gitignore` is GitHub's standard Node.js template, so a JavaScript/TypeScript (Node) stack is the expected direction, but no stack decision has been made in code.

## Commands

None yet. Once a `package.json` (or equivalent) exists, document the build, lint, test and single-test commands here.

## Architecture

None yet. Update this section once the first application code lands.
