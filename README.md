# Credivote Market

A prediction market for Nigeria's 2027 elections. People trade Yes and No shares on who becomes president, who gets the most votes in each state, and governorship races. The owner can switch the site to all subjects (sports, the naira, crypto and more) in Staff, Dev.

- **Home page words**: staff change the banners and countdown in Staff, Home page.

- **Free points**: no money value. Sign in with a wallet, or join with only a name.
- **USDC on Base**: shares are issued by [Gnosis Conditional Tokens](https://github.com/gnosis/conditional-tokens-contracts), the audited vault Polymarket also uses, unchanged. The USDC is held by `CredivoteMarket`. Hidden until the owner turns it on.
- **Questions are not public to create**: only wallets the owner lists.
- **States**: one presidential question for each state and the FCT, opened together from Staff, Create.
- **News**: headlines and links from Nigerian publishers and crypto news sites, with pictures, tied to the questions they affect.
- **Guide**: `/docs`, ten pages written in `src/web/docs.tsx`. Its examples use the trading maths itself.
- **People**: comments, top holders, activity, profiles, leaderboards by day, week and month.

## Set up on Cloudflare

1. Workers & Pages, Create, import this repository. Build command `npm run build`, deploy command `npx wrangler deploy`.
2. Create the database near your visitors, `npx wrangler d1 create credivote-eu --location weur`, and put its id in `wrangler.jsonc`.
3. Settings, Variables: add `OWNER_WALLET` with the owner's wallet address (0x...). Until it is set nobody can sign in as staff.
4. Optional secret `RPC_URL`: your own Base RPC address. Without it the public one is used.
5. Open the site in a wallet browser, tap Connect wallet, then Menu, Staff.

There is no private key anywhere in this project. Every payment is confirmed by a person in their own wallet.

## How a result is decided

Free points: the owner decides. More approvers can be set in Dev.
USDC: the owner decides on the contract (or several approvers, `approvals()`), then anyone can object for 24 hours with a deposit. After an objection it is decided once more. With no result 30 days after closing, anyone can void the question and every share pays 0.50.

## How the USDC side is built

`ConditionalTokens` (vault) issues the Yes and No shares to people's own wallets. `CredivoteMarket` holds the USDC and runs the trading pool, the results and the fees. `CredivoteDollar` stands for that USDC inside the vault, one for one.

- Buy: `buy()` after approving the exact USDC amount.
- Sell: send the shares to `CredivoteMarket`; it pays USDC back in the same transaction.
- Collect: send finished shares the same way, or call `settle()` and then `redeemPositions()` on the vault and `cash()` on the market, without our site.

Owner deploys both from Staff, Dev (two confirmations).

## Fees (USDC only)

`fee = shares x rate x price x (1 - price)`, on buying and selling. No fee on winnings. Defaults: Politics 4%, Economy 4%, Sports 5%, Culture 5%, Crypto 7%. The contract never allows more than 10%, and an open question keeps its rate.

## Deployed on Base

- CredivoteMarket: [`0xe0a78a321c509d4eb9fb0c3d4a96891088df2f7b`](https://basescan.org/address/0xe0a78a321c509d4eb9fb0c3d4a96891088df2f7b)
- CredivoteDollar: [`0x8F73B5fEb0492956a0a2B1B40ff2C659E7226D1f`](https://basescan.org/address/0x8F73B5fEb0492956a0a2B1B40ff2C659E7226D1f)
- Vault (Gnosis Conditional Tokens): [`0xD8CF82C1456bA0C94c0D9478BFef640C055C2C78`](https://basescan.org/address/0xD8CF82C1456bA0C94c0D9478BFef640C055C2C78)

The first version, `0x51b453184d654c2e0f2fef9a89c7b8727862d3f1`, is not used any more. Don't send anything to it.

## What the owner can and can't do on the contract

Can: decide results, list creators and approvers (a new approver waits 48 hours), pause buying (one question or all), set the limit per question, withdraw fees to any wallet, and send back tokens that reached the market contract by mistake.
**In an emergency: move all USDC, users' money included, to any wallet (`emergencyWithdraw`).** Buying, selling and every payment stop until all of it is back in the contract.
Can't: take shares from a wallet, change a question's rules, or move its closing time once a result was given.
The owner decides results alone unless more approvers are required, and can move the money, so users trust the owner to be honest.

**The vault has been audited by others. `CredivoteMarket` has tests but no outside audit. Get one, and legal advice, before real money.**

## Work on it

```
npm install && npm test && npm run build
cd contracts && npm install && npm test   # needs CredivoteMarket.sol, which is not published
```

## Pictures

The home banner uses art supplied by the project owner. The state map is simplified from [svg-maps](https://github.com/VictorCazanave/svg-maps) (CC BY 4.0).

News pictures load from the publishers. `contracts/vendor/ConditionalTokens.json` is the build Gnosis published (LGPL-3.0, licence beside it).

## Photos of candidates

Files in `public/faces` come from Wikimedia Commons and are cropped. Staff can replace them in Staff, Questions, "Photos of the answers".

- `tinubu.webp`: [Nosa Asemota](https://commons.wikimedia.org/wiki/File:Bola_Tinubu_portrait_(cropped).jpg), CC BY-SA 4.0
- `atiku.webp`: [Etauso](https://commons.wikimedia.org/wiki/File:Atiku_Abubakar_2023.jpg), CC0
- `obi.webp`: [Dgr8Josh](https://commons.wikimedia.org/wiki/File:H.E._Peter_Obi_(cropped).jpg), CC BY 4.0
- `sowore.webp`: [Mohamed Nanabhay](https://commons.wikimedia.org/wiki/File:Omoyele_Sowore_(29682338514).jpg), CC BY 2.0, 2016
