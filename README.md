# Credivote Market

Nigeria's prediction market. People trade Yes and No shares on elections, football, the naira, crypto and culture.

- **Free points**: no wallet, no money value, a leaderboard.
- **USDC on Base**: a smart contract holds the money. Hidden until the owner turns it on.
- **Questions are not public to create**: only wallets the owner lists.
- **States**: one presidential question for each state and the FCT, opened together from Staff, Create.
- **News**: headlines and links from Nigerian publishers, tied to the questions they affect.

## Set up on Cloudflare

1. Workers & Pages, Create, import this repository. Build command `npm run build`, deploy command `npx wrangler deploy`.
2. The first deploy creates the database. Nothing to copy.
3. Settings, Variables: add `OWNER_WALLET` with the owner's wallet address (0x...). Until it is set nobody can sign in as staff.
4. Optional secret `RPC_URL`: your own Base RPC address. Without it the public one is used.
5. Open `/staff` in a wallet browser and sign in.

There is no private key anywhere in this project. Every payment is confirmed by a person in their own wallet.

## How a result is decided

Free points: the approvers set in Dev must agree (2 by default).
USDC: 2 approvers agree on the contract, then anyone can object for 24 hours with a deposit. After an objection the approvers decide once more. With no result 30 days after closing, anyone can void the question and every share pays 0.50.

## Fees (USDC only)

`fee = shares x rate x price x (1 - price)`, on buying and selling. No fee on winnings. Defaults: Politics 4%, Economy 4%, Sports 5%, Culture 5%, Crypto 7%. The contract never allows more than 10%, and an open question keeps its rate.

## What the owner can and can't do on the contract

Can: list creators and approvers (a new approver waits 48 hours), pause buying, set the limit per question, choose the fee wallet.
Can't: take users' money, change a question's rules or closing time later, or decide a result alone.
The owner does choose the approvers, so users trust the owner to choose honest, independent people.

**The contract has tests but no outside audit. Get one, and legal advice, before real money.**

## Work on it

```
npm install && npm test && npm run build
cd contracts && npm install && npm test   # npm run export after changing the contract
```

## Pictures

The home banner uses art supplied by the project owner. The state map is simplified from [svg-maps](https://github.com/VictorCazanave/svg-maps) (CC BY 4.0).
