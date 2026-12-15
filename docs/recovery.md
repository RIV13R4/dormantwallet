# Recovery Lab

Helps a person restore their own wallet from their own backup, on their own computer. One HTML file with everything inside.

| Part | Where |
|---|---|
| Formats and integrity | `src/recovery/identify.ts` |
| Phrase check, addresses, comparison | `src/recovery/derive.ts` |
| Password of an Ethereum keystore | `src/recovery/keystore.ts` |
| Instructions, report | `src/recovery/guides.ts`, `src/recovery/report.ts` |
| Page | `src/recovery/lab.html`, `lab.css`, `ui.ts` |
| Build | `npx tsx scripts/build-recovery.ts` writes `src/recovery/dist/recovery-lab.html` |
| Served at | `/recovery-lab` (session needed), explained in `/recovery` |

The build has to run before `next build`, or at least before the app starts. Without it both pages say so. The same sources and library versions give the same SHA-256.

## Isolation
- The policy travels in a `<meta>` tag, so it also applies to the downloaded file: nothing is allowed except the page's own script and style, by hash. No connection, form, base or remote image.
- `frame-ancestors` and `sandbox allow-scripts allow-downloads` go only in the HTTP header. The sandbox gives the page an origin of its own: it cannot read the session cookie, storage or the application.
- The sandbox also blocks form submission, so the page uses buttons and no `<form>`.
- Downloaded and opened from disk there is no sandbox, but the rest of the policy applies.
- Spelling help, writing suggestions and page translation are switched off in the page, because a browser may use an online service for them. They are requests to the browser: one without extensions is still the advice.
- Clear everything, and leaving the page, empty the fields and results. JavaScript cannot erase text it has held from memory, hence the advice to restart the computer.

## Formats
A format is listed only if its signature was read in a primary source.

| Format | What is checked | Source |
|---|---|---|
| wallet.dat, Berkeley DB | Magic at byte 12, page size, number of pages, page numbers, version | [db.cpp](https://github.com/bitcoin/bitcoin/blob/master/src/wallet/db.cpp), [migrate.cpp, v28](https://github.com/bitcoin/bitcoin/blob/v28.0/src/wallet/migrate.cpp) |
| wallet.dat, SQLite | Header, page size and count, network in the application id | [SQLite file format](https://www.sqlite.org/fileformat2.html), db.cpp, [chainparams.cpp](https://github.com/bitcoin/bitcoin/blob/v28.0/src/kernel/chainparams.cpp), [Litecoin](https://github.com/litecoin-project/litecoin/blob/master/src/chainparams.cpp) |
| Encryption of both | Search for the record names `mkey`, `ckey`, `walletdescriptorckey` and their open versions. A hint, not a proof | [walletdb.cpp, v28](https://github.com/bitcoin/bitcoin/blob/v28.0/src/wallet/walletdb.cpp) |
| dumpwallet text | First and last line | [backup.cpp, v28](https://github.com/bitcoin/bitcoin/blob/v28.0/src/wallet/rpc/backup.cpp) |
| Wallet tool dump | First line and closing checksum line. The checksum is not recalculated | [dump.cpp](https://github.com/bitcoin/bitcoin/blob/master/src/wallet/dump.cpp) |
| Descriptors | Form, private keys. The checksum is not recalculated | [descriptors.md](https://github.com/bitcoin/bitcoin/blob/master/doc/descriptors.md) |
| Electrum, readable | JSON, version, type, declared encryption | [storage.py](https://github.com/spesmilo/electrum/blob/master/electrum/storage.py), [wallet_db.py](https://github.com/spesmilo/electrum/blob/master/electrum/wallet_db.py) |
| Electrum, encrypted | `BIE1` (password) or `BIE2` (hardware wallet) inside complete base64 | storage.py |
| Ethereum keystore V3 | JSON, lengths, derivation settings | [Web3 Secret Storage](https://ethereum.org/developers/docs/data-structures-and-encoding/web3-secret-storage/), [go-ethereum vectors](https://github.com/ethereum/go-ethereum/blob/master/accounts/keystore/testdata/v3_test_vector.json) |
| Blockchain.com | JSON wrapper, base64 in whole AES blocks | [wallet-crypto.js](https://github.com/blockchain/My-Wallet-V3/blob/master/src/wallet-crypto.js) |
| bitcoinj | Network name and the structure to the end | [wallet.proto](https://github.com/bitcoinj/bitcoinj/blob/master/core/src/main/proto/wallet.proto) |
| Armory | Signature and header length | [PyBtcWallet.py](https://github.com/etotheipi/BitcoinArmory/blob/master/armoryengine/PyBtcWallet.py) |
| BIP38 | Checksum, prefix, flags | [BIP38](https://github.com/bitcoin/bips/blob/master/bip-0038.mediawiki) |
| WIF | Checksum, prefix, length | chainparams.cpp of each coin, examples in BIP38 |
| BIP39 text | Word list and checksum | [reference vectors](https://github.com/trezor/python-mnemonic/blob/master/vectors.json) |
| ZIP | Directory at the end, encrypted files | [APPNOTE](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) |
| 7z | Header checksum, length | [7zFormat.txt](https://github.com/ip7z/7zip/blob/main/DOC/7zFormat.txt) |

Left out because no signature was verified: MultiBit HD, encrypted backups of mobile wallets, the first Blockchain.com wrapper (bare base64), Electrum files before JSON, GPG, OpenSSL and KeePass containers, RAR. They appear as "not recognised".

## Addresses
The first 20 of each path of the kind of address typed, account 0.

| Address | Paths |
|---|---|
| Bitcoin | `44'/0'`, `49'/0'`, `84'/0'`, `86'/0'`, receiving and change |
| Litecoin | `44'/2'`, `49'/2'`, `84'/2'`, receiving and change. No Taproot |
| Dogecoin | `44'/3'`, receiving and change |
| Ethereum / EVM | `44'/60'/0'/0/i` |
| TRON | `44'/195'/0'/0/i` |
| Solana | `44'/501'/i'/0'`, `44'/501'/i'`, `44'/501'` |

Sources: [BIP32](https://github.com/bitcoin/bips/blob/master/bip-0032.mediawiki), [44](https://github.com/bitcoin/bips/blob/master/bip-0044.mediawiki), [49](https://github.com/bitcoin/bips/blob/master/bip-0049.mediawiki), [84](https://github.com/bitcoin/bips/blob/master/bip-0084.mediawiki), [86](https://github.com/bitcoin/bips/blob/master/bip-0086.mediawiki), [SLIP-0010](https://github.com/satoshilabs/slips/blob/master/slip-0010.md), [SLIP-0044](https://github.com/satoshilabs/slips/blob/master/slip-0044.md), [EIP-55](https://github.com/ethereum/ERCs/blob/master/ERCS/erc-55.md), [TRON accounts](https://developers.tron.network/docs/account), prefixes from the chainparams.cpp of each coin ([Dogecoin](https://github.com/dogecoin/dogecoin/blob/master/src/chainparams.cpp)).

How far each one is proven:
- Against addresses in the BIP document: Bitcoin 84 and 86. For 49 the document only has a test network address, so its two hashes are compared instead.
- Against the [Trezor firmware tests](https://github.com/trezor/trezor-firmware/tree/main/common/tests/fixtures): Bitcoin 44 and 84, Litecoin 44, TRON, and the three forms of Solana.
- Ethereum: against the address of the same Trezor tests at `44'/60'/0'/0/0`.
- Dogecoin, and Litecoin 49 and 84: no published vector was found. They were compared on 15 December 2026 with a second implementation written only with OpenSSL, together with all the Bitcoin and Litecoin ones except Taproot: 2,520 addresses, no difference.

The scrypt example printed on the ethereum.org page on 15 December 2026 does not reproduce its own derived key from its own salt and settings (checked with two libraries). The tests use the vector of go-ethereum, which does.

## Limits that will not be lifted
- A file with several phrases or keys is named and counted, but its checksums are not checked: that would be trying a list.
- One phrase, one address, one password, typed by a person. No lists, no import, no automatic attempts.
- It never suggests, completes or searches for words, and never tries variations of a password. After each wrong password there is a longer wait: 2, 4, 8 seconds, up to five minutes.
- No comparison with the database of the application.
- It never shows a key or phrase, not even one found in the file. The report has no field for them, nor for the file name.
- It decrypts nothing. Electrum, Bitcoin Core, BIP38 and the rest are opened in their own software.

## If something is changed
Run `npx vitest run tests/recovery.test.ts`, build, and open the file once in a browser both from disk and from `/recovery-lab`: the sandbox blocks things that work from disk.
