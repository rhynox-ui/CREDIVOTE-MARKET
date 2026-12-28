# Credivote Market

Nigeria's prediction market. People trade Yes and No shares on football, the naira, music, crypto, elections and anything else happening in Nigeria.

- **Home page words**: staff change the banners and countdown in Staff, Home page.

- **Free points**: no money value. Sign in with Google, email or a wallet, or join with only a name.
- **USDC on Base**: the money sits in [Gnosis Conditional Tokens](https://github.com/gnosis/conditional-tokens-contracts), the audited vault Polymarket also uses, unchanged. Hidden until the owner turns it on.
- **Questions are not public to create**: only wallets the owner lists.
- **States**: one presidential question for each state and the FCT, opened together from Staff, Create.
- **News**: headlines and links from Nigerian publishers and crypto news sites, with pictures, tied to the questions they affect.
- **Guide**: `/docs`, ten pages written in `src/web/docs.tsx`. Its examples use the trading maths itself.
- **People**: comments, top holders, activity, profiles, leaderboards by day, week and month.

## Set up on Cloudflare

1. Workers & Pages, Create, import this repository. Build command `npm run build`, deploy command `npx wrangler deploy`.
2. The first deploy creates the database. Nothing to copy.
3. Settings, Variables: add `OWNER_WALLET` with the owner's wallet address (0x...). Until it is set nobody can sign in as staff.
4. Optional secret `RPC_URL`: your own Base RPC address. Without it the public one is used.
5. Open the site in a wallet browser, tap Connect wallet, then Menu, Staff.
6. Optional, Google and email sign-in: make a free project at portal.cdp.coinbase.com, add the site's address under its allowed domains, and paste the public Project ID in Staff, Dev. Each person then gets a wallet of their own (Coinbase Embedded Wallets). Empty field: only wallet sign-in is shown.

There is no private key anywhere in this project. Every payment is made by a person from their own wallet. For Google and email accounts Coinbase guards the key and signs for the signed-in person; our server never takes part.

## How a result is decided

Free points: the approvers set in Dev must agree (2 by default).
USDC: 2 approvers agree on the contract, then anyone can object for 24 hours with a deposit. After an objection the approvers decide once more. With no result 30 days after closing, anyone can void the question and every share pays 0.50.

## How the USDC side is built

`ConditionalTokens` (vault) holds every USDC and issues the Yes and No shares to people's own wallets. `CredivoteMarket` is the trading pool, the approvers and the fees.

- Buy: `buy()` after approving the exact USDC amount.
- Sell: send the shares to `CredivoteMarket`; it pays USDC back in the same transaction.
- Collect: send finished shares the same way, or call `settle()` and then `redeemPositions()` on the vault, without our site.

Owner deploys both from Staff, Dev (two confirmations).

## Fees (USDC only)

`fee = shares x rate x price x (1 - price)`, on buying and selling. No fee on winnings. Defaults: Politics 4%, Economy 4%, Sports 5%, Culture 5%, Crypto 7%. The contract never allows more than 10%, and an open question keeps its rate.

## What the owner can and can't do on the contract

Can: list creators and approvers (a new approver waits 48 hours), pause buying, set the limit per question, choose the fee wallet.
Can't: take users' money, change a question's rules or closing time later, or decide a result alone.
The owner does choose the approvers, so users trust the owner to choose honest, independent people.

**The vault has been audited by others. `CredivoteMarket` has tests but no outside audit. Get one, and legal advice, before real money.**

## Work on it

```
npm install && npm test && npm run build
cd contracts && npm install && npm test   # npm run export after changing the contract
```

## Pictures

The home banner uses art supplied by the project owner. The state map is simplified from [svg-maps](https://github.com/VictorCazanave/svg-maps) (CC BY 4.0).

News pictures load from the publishers. `contracts/vendor/ConditionalTokens.json` is the build Gnosis published (LGPL-3.0, licence beside it).
