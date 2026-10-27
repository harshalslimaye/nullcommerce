# Null Commerce

Null Commerce helps online store owners see their store the way their shoppers do, and find out why people leave without buying.

It sends fictional shoppers through a merchant's real store and reports which products they nearly bought, why they didn't, and what the merchant could fix.

## How it works

1. **Scan the store.** The merchant enters their store's address. Null Commerce reads the store to understand what it sells, at what prices, how it presents itself, and who it's likely to appeal to.
2. **Choose the shopper mix.** Null Commerce suggests which kinds of shoppers to simulate: ages, life stages, budgets, and reasons for buying (gift, replacement, upgrade, treat). The merchant can adjust the mix.
3. **Create simulated shoppers.** Each fictional shopper gets a background, a budget, a device, and a concrete mission, for example "a gift for my sister's birthday next week, under a set amount, shopping on a phone".
4. **Send them through the store.** Each shopper browses the real store the way a person would: searching, filtering, comparing products and reading pages. Each one stops at the point of deciding whether to buy.
5. **Report what they ran into.** Every shopper reports:
   - products they considered but rejected, and why
   - information they couldn't find
   - prices that didn't feel worth it
   - pages that were hard to navigate, search or filter

   Each finding points to the page where it happened and, where it applies, says what would have changed the shopper's mind.

## What merchants get

- **Product-level reasons for rejection**, not just a conversion number.
- **Fixable problems kept apart from simple mismatches.** A missing size chart is fixable; a shopper who wanted something else is not.
- **Evidence for every finding**, tied to the pages actually visited.
- **Honest counts**, such as "4 of 10 simulated shoppers…".

## Guardrails

Null Commerce is built to observe a store, never to change it:

- **No transactions.** Simulated shoppers never place orders, enter payment details, create accounts, log in, subscribe, or submit forms that change store state. Checkout, payment, account and sign-up flows are blocked at the browser and network layer.
- **Authorised stores only.** Runs are limited to stores the merchant owns or is authorised to test, and ownership is verified before any run.
- **Polite crawling.** Null Commerce honours `robots.txt` and the store's rules for automated visitors, and rate-limits its requests.
- **Honest reporting.** Results are counts of simulated shoppers. They are not real-customer percentages, predicted conversion rates or guaranteed sales impact, and recommendations are framed as things to test.
- **Evidence or it didn't happen.** Every finding references the page(s) it came from. Findings without supporting evidence are dropped or flagged.

## Project status

Early stage. The repository is scaffolded but has no application code yet. The expected stack is JavaScript/TypeScript on Node.js.

## Contributing

See [AGENTS.md](AGENTS.md) for guidance on working in this repository, including the hard rules every change must respect.
