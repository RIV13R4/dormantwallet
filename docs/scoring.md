# Dormancy: classes, score and confidence

Method version 1 (`src/server/domain/dormancy.ts`).

## Two clocks
Receiving is not spending. Anyone can send funds to any address, and people do send "dust" to famous old
wallets: on 22 May 2026 many of the 2009 miner addresses in our index received some. So every wallet has two classes:

- **By spending** (`spendClass`): time since the last outgoing transaction. If it never spent, since its first receipt. This is the default in the interface.
- **By movement** (`classification`): time since the last transaction of any kind.

Default limits, changeable in Settings: Dormant 1 to 3 years, Long dormant 3 to 5, Deep dormant 5 to 10, Ancient over 10.

## Score, 0 to 100
| Component | Weight | Value |
|---|---|---|
| Time without spending | 50 | years / 10, at most 1 |
| Time without movement | 30 | years / 10, at most 1 |
| Low activity over its life | 10 | 1 / (1 + transactions per year). On Ethereum, transactions sent |
| Quiet recently | 10 | years since the last receipt / 2, at most 1 |

An unknown component is left out and the rest is scaled to 100. Nothing is guessed.

## Confidence
- **High**: the whole life of the address was taken into account and agrees with its balance.
- **Medium**: the key dates are known, but the history is partial or does not add up exactly.
- **Low**: the last spend could not be dated.

## How dates are obtained
- **Bitcoin**: transaction lists. Wallets with up to 50 transactions are read in groups from Blockchain.com and accepted only when the count and the sum match the balance. The rest come from two Esplora explorers. If the sources disagree (coins paid to a bare public key), the Blockchain.com history is used.
- **Ethereum**: from the state of the account at past blocks. The count of sent transactions never goes down, and while it stays the same the balance can only grow, so a binary search finds first use, last spend and last change. In bulk this is precise to about a day and never earlier than the real event, so inactivity is not overstated. "Verify now" locates the exact block.

## Limits
- Smart contracts (including multi-signature wallets) are listed but not classified.
- On Ethereum, ETH that leaves through a delegated account without a transaction of its own (EIP-7702) could be dated wrongly.
- Only 12 well-known tokens are checked, and only for wallets that also hold enough ETH.
- The score says nothing about abandonment, ownership or security.
