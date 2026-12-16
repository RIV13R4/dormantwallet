# Wallet Tracer

It reads the public transfers of an address, draws who it has dealt with, and works out where its money came from.

## What is read
| Network | What | How much of each address |
|---|---|---|
| Bitcoin, Litecoin | Every transaction | All of them up to 1,000. Beyond that the address counts as busy and only the latest 50 are read |
| Ethereum | Transactions, transfers made by contracts, and tokens of the checked list | The latest 400 of each kind, and the first 150 transactions |
| TRON | TRX transfers and tokens of the checked list | The first and the latest 200 of each kind. TRX sent from inside contracts is missing |
| Solana | SOL transfers | All up to 24 transactions, otherwise the first and the latest 12. Over 1,000, only the latest 24 |

The page of each address says what was read and what is missing. What was read is kept for 12 hours, and then read again when somebody opens the address. An investigation holds up to 60 opened addresses. Counterparties are not added to the wallet database.

Left out on purpose, and counted in the notes: transfers of zero and tokens outside the checked list. Both are used to fill the history of strangers with fake connections.

## Bitcoin and Litecoin: who paid whom
A transaction there joins all its inputs and then pays all its outputs, so the chain does not say which input paid which output.
- Each output is divided among the senders in proportion to what they put in. Those amounts carry the sign ≈.
- What returns to one of the senders is change and not a payment. Change that goes to a new address cannot be told apart, so it appears as a payment.

## Where the money came from
Starting at the wallet with 100%, each step back divides the share of an address among those who had paid it **before** it made the payment, in proportion to the amounts at today's prices. In forensic accounting this is called the haircut or pro rata method. Other conventions (first in first out, or poison) give other results with the same data.

| The trail ends at | Because |
|---|---|
| Newly mined coins | They had no earlier owner |
| A named service, a contract or a very busy address | Coins of many people mix there |
| An address on the sanctions list | It is worth stopping at |
| A transaction shaped like a CoinJoin | Who paid whom cannot be known |
| An address without earlier receipts | The source lists nothing earlier. On Ethereum it may come from the genesis sale |
| An address that was not opened | Open it to continue |

When only a part of the receipts could be read, the page says so and the shares only refer to that part.

## Observations
| Observation | Exact rule |
|---|---|
| Sanctions list | The address, or a direct counterparty of it, is on the copy of the OFAC list |
| Money passes through | 80% or more of what was received, in one asset, left within 24 hours |
| Paid, or collected from, many addresses | 20 or more different ones within 24 hours |
| CoinJoin shape | Five or more senders and five or more equal outputs |
| Spent after years of silence | Three years or more without transfers before a spend. Only when the whole history was read |
| Signs together | The address shared the inputs of a transaction with others. Often one owner, but not always |
| Newly mined coins | It received block rewards |
| Very busy | More transactions than can be followed |

They are never added up into a score. Payrolls, shops, exchanges and donations produce the same patterns.

## Names
- **OFAC**: the open source project [ofac-sanctioned-digital-currency-addresses](https://github.com/0xB10C/ofac-sanctioned-digital-currency-addresses) (MIT) extracts the addresses from the official file. It is copied once a day while the tracer is used. The [official search](https://sanctionssearch.ofac.treas.gov/) is the one that counts. Addresses removed from the official list disappear from the copy too.
- **Blockscout public tags**, only on Ethereum and only proper names. They come from several projects and can be wrong.

## API
| Request | Use |
|---|---|
| `POST /api/traces` `{network, address, hops}` | Start an investigation |
| `GET /api/traces/:id?min=1` | Drawing, origins and findings |
| `GET /api/traces/:id/address?address=` | Counterparties and transfers of one address |
| `POST /api/traces/:id` `{action: "open", address}` | Open an address |
| `POST /api/traces/:id` `{action: "follow", direction, hops, width}` | Follow the largest payers (`BACK`) or receivers (`FORWARD`) |
| `GET /api/traces/:id/export` | CSV with every transfer |
