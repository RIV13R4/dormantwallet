import { createHash } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync } from "@scure/bip39";
import { beforeAll, describe, expect, it } from "vitest";
import { buildLab } from "../scripts/build-recovery";
import { addressText, checkPhrase, compare, deriveAddresses, ed25519Node, pathsFor, payloadOf, readAddress } from "@/recovery/derive";
import { GUIDES } from "@/recovery/guides";
import { hex, identify, keyText } from "@/recovery/identify";
import { checkPassword, keystoreProblem, waitAfter } from "@/recovery/keystore";
import { report } from "@/recovery/report";

// Every key, phrase and password below is a published test vector. Sources in docs/recovery.md.
const un = (h: string) => Uint8Array.from(Buffer.from(h, "hex"));
const text = (s: string) => new TextEncoder().encode(s);
const ABOUT = `${"abandon ".repeat(11)}about`;
const ALL = "all ".repeat(12).trim();
const at = (phrase: string, target: string, pass = "") => { const t = readAddress(target); if ("error" in t) throw new Error(t.error); return compare(phrase, pass, t).match?.path ?? null; };
const states = (b: Uint8Array) => identify(b).checks.map((c) => c.state);

const WEB3 = { // go-ethereum, accounts/keystore/testdata/v3_test_vector.json. The first one is also in the Web3 Secret Storage definition
  pbkdf2: { crypto: { cipher: "aes-128-ctr", cipherparams: { iv: "6087dab2f9fdbbfaddc31a909735c1e6" }, ciphertext: "5318b4d5bcd28de64ee5559e671353e16f075ecae9f99c7a79a38af5f869aa46", kdf: "pbkdf2", kdfparams: { c: 262144, dklen: 32, prf: "hmac-sha256", salt: "ae3cd4e7013836a3df6bd7241b12db061dbe2c6785853cce422d148a624ce0bd" }, mac: "517ead924a9d0dc3124507e3393d175ce3ff7c1e96529c6c555ce9e51205e9b2" }, id: "3198bc9c-6672-5ab3-d995-4942343ae5b6", version: 3 },
  scrypt: { crypto: { cipher: "aes-128-ctr", cipherparams: { iv: "83dbcc02d8ccb40e466191a123791e0e" }, ciphertext: "d172bf743a674da9cdad04534d56926ef8358534d458fffccd4e6ad2fbde479c", kdf: "scrypt", kdfparams: { dklen: 32, n: 262144, p: 8, r: 1, salt: "ab0c7876052600dd703518d6fc3fe8984592145b591fc8fb5c6d43190334ba19" }, mac: "2103ac29920d71da29f15d75b4a16dbe95cfd7ff8faea1056c33131d846e3097" }, id: "3198bc9c-6672-5ab3-d995-4942343ae5b6", version: 3 },
};
const WIF = "5KN7MzqK5wt2TP1fQCYyHBtDrXdJuXbUzm4A9rKAteGu3Qi5CVR", WIF2 = "L44B5gGEpqEDRS9vVPz7QT35jcBG2r3CZwSwQ4fCewXAhAhqGVpP"; // BIP38, "TestingOneTwoThree"
const B38 = ["6PRVWUbkzzsbcVac2qwfssoUJAN1Xhrg6bNk8J7Nzm5H7kxEbn2Nh2ZoGg", "6PYNKZ1EAgYgmQfmNVamxyXVWHzK5s6DGhwP4J5o44cvXdoY7sRzhtpUeo", "6PfQu77ygVyJLZjfvMLyhLMQbYnu5uguoJJ4kMCLqWwPEdfpwANVS76gTX"];

describe("phrase", () => {
  it.each([ // BIP39 vectors of the reference implementation, passphrase TREZOR
    ["abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about", "c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04"],
    ["legal winner thank year wave sausage worth useful legal winner thank yellow", "2e8905819b8723fe2c1d161860e5ee1830318dbf49a83bd451cfb8440c28bd6fa457fe1296106559a3c80937a1c1069be3a3a5bd381ee6260e8d9739fce1f607"],
    ["void come effort suffer camp survey warrior heavy shoot primary clutch crush open amazing screen patrol group space point ten exist slush involve unfold", "01f5bced59dec48e362f2c45b5de68b9fd6c92c6634f44d6d40aab69056506f0e35524a518034ddc1192e1dacd32c1ed3eaa3c3b131c88ed8e7e54c49a5d0998"],
  ])("accepts %s", (phrase, seed) => { expect(checkPhrase(phrase).ok).toBe(true); expect(hex(mnemonicToSeedSync(phrase, "TREZOR"))).toBe(seed); });
  it("says which word is wrong and never proposes another", () => {
    const typo = checkPhrase(ABOUT.replace("about", "abuot"));
    expect(typo).toMatchObject({ ok: false }); expect(typo.message).toContain("number 12"); expect(typo.message).not.toMatch(/about|abuot|did you mean/i);
    const order = checkPhrase(`about ${"abandon ".repeat(11)}`);
    expect(order.ok).toBe(false); expect(order.message).toContain("checksum"); expect(order.message).not.toMatch(/abandon|about/);
  });
  it("takes one phrase, whole", () => {
    expect(checkPhrase("abandon ".repeat(11)).message).toContain("Number of words: 11");
    expect(checkPhrase(`${ABOUT}\n${ABOUT}\n${ABOUT}`).message).toContain("one phrase only");
    expect(checkPhrase("").ok).toBe(false);
    expect(checkPhrase(`  ${ABOUT.toUpperCase().replace(/ /g, "\n ")} `).ok).toBe(true);
  });
});

describe("derivation", () => {
  it("BIP32 vector 1", () => {
    const m = HDKey.fromMasterSeed(un("000102030405060708090a0b0c0d0e0f"));
    expect(m.publicExtendedKey).toBe("xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8");
    expect(m.derive("m/0'/1/2'").publicExtendedKey).toBe("xpub6D4BDPcP2GT577Vvch3R8wDkScZWzQzMMUm3PWbmWvVJrZwQY4VUNgqFJPMM3No2dFDFGTsxxpG5uJh7n7epu4trkrX7x7DogT5Uv6fcLW5");
  });
  it.each([ // SLIP-0010, ed25519 vectors 1 and 2
    ["000102030405060708090a0b0c0d0e0f", [], "2b4be7f19ee27bbf30c667b642d5f4aa69fd169872f8fc3059c08ebae2eb19e7", "90046a93de5380a72b5e45010748567d5ea02bbf6522f979e05c0d8d8ca9fffb", "a4b2856bfec510abab89753fac1ac0e1112364e7d250545963f135f2a33188ed"],
    ["000102030405060708090a0b0c0d0e0f", [0, 1, 2, 2, 1000000000], "8f94d394a8e8fd6b1bc2f3f49f5c47e385281d5c17e65324b0f62483e37e8793", "68789923a0cac2cd5a29172a475fe9e0fb14cd6adb5ad98a3fa70333e7afa230", "3c24da049451555d51a7014a37337aa4e12d41e485abccfa46b47dfb2af54b7a"],
    ["fffcf9f6f3f0edeae7e4e1dedbd8d5d2cfccc9c6c3c0bdbab7b4b1aeaba8a5a29f9c999693908d8a8784817e7b7875726f6c696663605d5a5754514e4b484542", [0, 2147483647, 1, 2147483646, 2], "551d333177df541ad876a60ea71f00447931c0a9da16f227c11ea080d7391b8d", "5d70af781f3a37b829f0d060924d5e960bdc02e85423494afc0b1a41bbe196d4", "47150c75db263559a70d5778bf36abbab30fb061ad69f69ece61a72b0cfa4fc0"],
  ])("SLIP-0010 %s %j", (seed, path, key, chain, pub) => {
    const n = ed25519Node(un(seed), path);
    expect([hex(n.subarray(0, 32)), hex(n.subarray(32)), hex(ed25519.getPublicKey(n.subarray(0, 32)))]).toEqual([key, chain, pub]);
  });
  it.each([ // BIP84 and BIP86
    ["bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu", "m/84'/0'/0'/0/0"], ["bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g", "m/84'/0'/0'/0/1"], ["bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el", "m/84'/0'/0'/1/0"],
    ["bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr", "m/86'/0'/0'/0/0"], ["bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh", "m/86'/0'/0'/0/1"], ["bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7", "m/86'/0'/0'/1/0"],
  ])("finds %s", (address, path) => expect(at(ABOUT, address)).toBe(path));
  it("BIP49 script and hash (the document only has a test network address)", () => {
    const pub = un("03a1af804ac108a8a51782198c2d034b28bf90c8803f5a53f76276fa69a4eae77f");
    expect(hex(payloadOf("pkh", pub))).toBe("38971f73930f6c141d977ac4fd4a727c854935b3");
    expect(hex(payloadOf("sh-wpkh", pub))).toBe("336caa13e08b96080a32b5d818d59b4ab3b36742");
    expect(pathsFor("Bitcoin", "sh-wpkh")[0]).toBe("m/49'/0'/0'/0/*");
  });
  it.each([ // Trezor firmware test fixtures, phrase "all all ... all"
    ["1JAd7XCBzGudGpJQSDSfpmJhiygtLQWaGL", "m/44'/0'/0'/0/0"], ["1DyHzbQUoQEsLxJn6M7fMD8Xdt1XvNiwNE", "m/44'/0'/0'/1/0"], ["bc1qannfxke2tfd4l7vhepehpvt05y83v3qsf6nfkk", "m/84'/0'/0'/0/0"],
    ["LcubERmHD31PWup1fbozpKuiqjHZ4anxcL", "m/44'/2'/0'/0/0"], ["LVWBmHBkCGNjSPHucvL2PmnuRAJnucmRE6", "m/44'/2'/0'/0/1"],
    ["TY72iA3SBtrds3QLYsS7LwYfkzXwAXCRWT", "m/44'/195'/0'/0/0"], ["TQSw9qVAigRwfgPdf7aW4wxbG9tFitexg2", "m/44'/195'/0'/0/2"],
    ["14CCvQzQzHCVgZM3j9soPnXuJXh1RmCfwLVUcdfbZVBS", "m/44'/501'/0'/0'"], ["4UR47Kp4FxGJiJZZGSPAzXqRgMmZ27oVfGhHoLmcHakE", "m/44'/501'/0'"], ["zZqNUDNijfbMXFy2wVCdJSm9MeMfxBMdxBqseSuiSW6", "m/44'/501'"],
  ])("finds %s", (address, path) => expect(at(ALL, address)).toBe(path));
  it("Ethereum and TRON: from public key to address", () => {
    const pub = secp256k1.getPublicKey(un("7a28b5ba57c53603b0b07b56bba752f7784bf506fa95edc395f5cf6c7514fe9d"), true); // Web3 Secret Storage
    expect(hex(payloadOf("evm", pub))).toBe("008aeeda4d805471df9b2a5b0f38a0c3bcba786b");
    const tron = payloadOf("tron", un("045f81956d5826bad7d30daed2b5c8c98e72046c1ec8323da336445476183fb7ca54ba511b8b782bc5085962412e8b9879496e3b60bebee7c36987d1d5848b9a50")); // TRON documentation
    expect(addressText("TRON", "tron", tron)).toBe("TDp4x8kCJ6aHz8wnqZgkaVQAm2ajH1og3L");
    expect(pathsFor("Ethereum / EVM", "evm")).toEqual(["m/44'/60'/0'/0/*"]);
    expect(pathsFor("Dogecoin", "pkh")[0]).toBe("m/44'/3'/0'/0/*");
    expect(deriveAddresses(ABOUT.split(" "), "", "Dogecoin", "pkh")[0].address).toMatch(/^D/);
  });
  it("finds the derived address of every kind, in any form it can be written", () => {
    for (const [coin, kind] of [["Ethereum / EVM", "evm"], ["Dogecoin", "pkh"], ["Litecoin", "sh-wpkh"], ["Litecoin", "wpkh"], ["Bitcoin", "sh-wpkh"]] as const) {
      const all = deriveAddresses(ABOUT.split(" "), "", coin, kind), last = all.at(-1)!;
      expect(all).toHaveLength(pathsFor(coin, kind).length * 20);
      expect(at(ABOUT, last.address)).toBe(last.path);
      if (kind === "evm") expect(at(ABOUT, last.address.toLowerCase())).toBe(last.path);
      if (kind === "wpkh") expect(at(ABOUT, last.address.toUpperCase())).toBe(last.path);
      expect(Object.keys(last).sort()).toEqual(["address", "coin", "index", "path"]);
    }
  });
  it("another passphrase or phrase does not match, and an invalid phrase is refused", () => {
    expect(at(ABOUT, "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu", "TREZOR")).toBeNull();
    expect(at(ALL, "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu")).toBeNull();
    expect(() => at("abandon ".repeat(12), "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu")).toThrow();
  });
  it("reads one address and catches mistakes", () => {
    for (const a of ["0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed", "0x52908400098527886E0F7030069857D2E4169EE7", "0xde709f2102306220921060314715629080e2fb77"]) expect(readAddress(a)).toHaveProperty("payload"); // EIP-55
    for (const a of ["0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD", "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyv", "1JAd7XCBzGudGpJQSDSfpmJhiygtLQWaGM", "", "hello", WIF, ABOUT, "TY72iA3SBtrds3QLYsS7LwYfkzXwAXCRWT\nTFz2CJn9CJb8C4i1Gke3jmZX2fRMJxniH2"]) expect(readAddress(a)).toHaveProperty("error");
  });
});

describe("keystore password", () => {
  it("checks the two official vectors", { timeout: 120_000 }, async () => {
    expect(await checkPassword(WEB3.pbkdf2, "testpassword")).toBe(true);
    expect(await checkPassword(WEB3.pbkdf2, "testpassworD")).toBe(false);
    expect(await checkPassword(WEB3.scrypt, "testpassword")).toBe(true);
    const short = { version: 3, crypto: { cipher: "aes-128-ctr", cipherparams: { iv: "3ca92af36ad7c2cd92454c59cea5ef00" }, ciphertext: "108b7d34f3442fc26ab1ab90ca91476ba6bfa8c00975a49ef9051dc675aa", kdf: "scrypt", kdfparams: { dklen: 32, n: 2, r: 8, p: 1, salt: "d0769e608fb86cda848065642a9c6fa046845c928175662b8e356c77f914cd3b" }, mac: "75d0e6759f7b3cefa319c3be41680ab6beea7d8328653474bd06706d4cc67420" } };
    expect(await checkPassword(short, "foo")).toBe(true);
  });
  it("refuses settings that would exhaust the computer, and waits longer each time", async () => {
    const evil = (kdfparams: object) => ({ ...WEB3.scrypt, crypto: { ...WEB3.scrypt.crypto, kdfparams: { ...WEB3.scrypt.crypto.kdfparams, ...kdfparams } } });
    for (const k of [{ n: 2 ** 30 }, { n: 1000 }, { r: 10_000 }, { p: 1e9 }, { dklen: 1e9 }, { n: "262144" }]) expect(keystoreProblem(evil(k))).toBeTruthy();
    await expect(checkPassword(evil({ n: 2 ** 30 }), "x")).rejects.toThrow();
    expect(keystoreProblem(null)).toBeTruthy(); expect(keystoreProblem([])).toBeTruthy();
    expect([0, 1, 2, 3, 20].map(waitAfter)).toEqual([0, 2, 4, 8, 300]);
  });
});

/** Synthetic files with the layout of the documented headers. */
function bdb(pages = 4, size = 4096) {
  const b = Buffer.alloc(pages * size);
  for (let p = 0; p < pages; p++) b.writeUInt32LE(p, p * size + 8);
  b.writeUInt32LE(0x00053162, 12); b.writeUInt32LE(9, 16); b.writeUInt32LE(size, 20); b.writeUInt32LE(pages - 1, 32);
  return b;
}
function sqlite(app = "f9beb4d9", pages = 3) {
  const b = Buffer.alloc(pages * 4096);
  b.write("SQLite format 3\0", 0, "latin1"); b.writeUInt16BE(4096, 16); b.set([1, 1, 0, 64, 32, 32], 18);
  b.writeUInt32BE(7, 24); b.writeUInt32BE(pages, 28); b.writeUInt32BE(7, 92); b.write(app, 68, "hex");
  return b;
}
const field = (n: number, data: Uint8Array | string) => { const d = Buffer.from(data as string); return Buffer.concat([Buffer.from([n * 8 + 2, d.length]), d]); };

describe("backup files", () => {
  it("Bitcoin Core wallet.dat, both kinds", () => {
    const b = bdb();
    expect(identify(b)).toMatchObject({ id: "core-bdb", encrypted: "Not determined" }); expect(states(b)).not.toContain("bad");
    b.write("\x04mkey", 5000, "latin1"); expect(identify(b).encrypted).toMatch(/^Yes/);
    const open = bdb(); open.write("\x03key!", 5000, "latin1"); expect(identify(open).contains).toContain("WITHOUT");
    expect(states(b.subarray(0, 9000))).toContain("bad");
    const broken = bdb(); broken.writeUInt32LE(99, 2 * 4096 + 8); expect(states(broken)).toContain("bad");
    const s = sqlite(); s.write("\x14walletdescriptorckey", 5000, "latin1");
    expect(identify(s)).toMatchObject({ id: "core-sqlite" }); expect(identify(s).encrypted).toMatch(/^Yes/); expect(states(s)).not.toContain("bad");
    expect(states(s.subarray(0, 8192))).toContain("bad");
    expect(identify(sqlite("fbc0b6db")).software).toContain("Litecoin"); expect(identify(sqlite("00000000")).id).toBe("unknown");
  });
  it("text exports of Bitcoin Core", () => {
    const dump = `# Wallet dump created by Bitcoin Core v28.0.0\n# * Created on 2020-01-01T00:00:00Z\n\n${WIF2} 2020-01-01T00:00:00Z reserve=1 # addr=x\n\n# End of dump\n`;
    expect(identify(text(dump))).toMatchObject({ id: "core-dumpwallet", checks: [{ state: "ok" }] }); expect(states(text(dump.slice(0, -8)))).toEqual(["bad"]);
    expect(identify(text(`BITCOIN_CORE_WALLET_DUMP,1\nformat,bdb\n00,11\nchecksum,${"ab".repeat(32)}\n`))).toMatchObject({ id: "core-tool-dump", checks: [{ state: "ok" }] });
    const pub = "wpkh(xpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs/0/*)#abcdefgh"; // synthetic
    expect(identify(text(pub))).toMatchObject({ id: "descriptors", contains: expect.stringContaining("public keys only") });
    expect(identify(text(JSON.stringify({ descriptors: [{ desc: `pkh(${WIF2})` }] }))).contains).toContain("WITH private keys");
  });
  it("Electrum, Ethereum, Blockchain.com", () => {
    const plain = JSON.stringify({ seed_version: 17, wallet_type: "standard", use_encryption: false, keystore: { type: "bip32", seed: ABOUT, xprv: "x" } });
    expect(identify(text(plain))).toMatchObject({ id: "electrum" }); expect(identify(text(plain)).contains).toContain("UNENCRYPTED");
    expect(identify(text(`${plain},\n{"op":"replace"}`))).toMatchObject({ id: "electrum", checks: [{ state: "warn" }, {}] });
    for (const [m, who] of [["BIE1", "password"], ["BIE2", "hardware"]]) { const f = identify(text(Buffer.concat([Buffer.from(m), Buffer.alloc(101, 7)]).toString("base64"))); expect(f.id).toBe("electrum-encrypted"); expect(f.encrypted).toContain(who); }
    const eth = JSON.stringify(WEB3.scrypt);
    expect(identify(text(eth)).id).toBe("ethereum"); expect(states(text(eth))).not.toContain("bad");
    expect(identify(text(eth.slice(0, 300)))).toMatchObject({ id: "ethereum", checks: [{ state: "bad" }] });
    expect(states(text(JSON.stringify({ ...WEB3.scrypt, version: 1 })))).toContain("bad");
    const bc = { pbkdf2_iterations: 5000, version: 3, payload: Buffer.alloc(64, 5).toString("base64") };
    expect(identify(text(JSON.stringify(bc)))).toMatchObject({ id: "blockchain" }); expect(states(text(JSON.stringify(bc)))).not.toContain("bad");
    expect(states(text(JSON.stringify({ ...bc, payload: bc.payload.slice(0, 40) })))).toContain("bad");
  });
  it("bitcoinj, Armory, archives", () => {
    const key = (...f: Buffer[]) => field(3, Buffer.concat(f));
    const enc = Buffer.concat([field(1, "org.bitcoin.production"), key(Buffer.from([8, 2]), field(6, field(1, "iv"))), Buffer.from([0x28, 2])]);
    expect(identify(enc)).toMatchObject({ id: "bitcoinj", encrypted: "Yes: scrypt and AES", checks: [{ state: "ok" }] });
    const open = Buffer.concat([field(1, "org.bitcoin.production"), key(Buffer.from([8, 3]), field(2, ABOUT))]);
    expect(identify(open).contains).toContain("recovery phrase"); expect(states(open.subarray(0, -5))).toEqual(["bad"]);
    const arm = Buffer.concat([un("ba57414c4c455400"), Buffer.alloc(2200)]);
    expect(identify(arm)).toMatchObject({ id: "armory", checks: [{ state: "ok" }] }); expect(states(arm.subarray(0, 500))).toEqual(["bad"]);
    const local = Buffer.alloc(30), dir = Buffer.alloc(46), end = Buffer.alloc(22);
    local.writeUInt32LE(0x04034b50); dir.writeUInt32LE(0x02014b50); dir.writeUInt16LE(1, 8); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(30, 16);
    const zip = Buffer.concat([local, dir, end]);
    expect(identify(zip)).toMatchObject({ id: "zip", encrypted: "Yes: 1 of 1 files", checks: [{ state: "ok" }] }); expect(states(zip.subarray(0, -5))).toEqual(["bad"]);
    expect(identify(un("377abcaf271c0004")).id).toBe("7z");
  });
  it("keys and phrases in text", () => {
    expect(B38.map((k) => keyText(k)?.kind)).toEqual(["bip38", "bip38", "bip38"]);
    expect([WIF, WIF2].map(keyText)).toEqual([{ kind: "wif", coin: "Bitcoin" }, { kind: "wif", coin: "Bitcoin" }]);
    expect(keyText(`${WIF.slice(0, -1)}S`)).toBeNull();
    expect(identify(text(`paper wallet\n${B38[0]}\n`)).id).toBe("bip38"); expect(identify(text(WIF)).id).toBe("wif");
    expect(identify(text(`my notes\n${ABOUT}\n`))).toMatchObject({ id: "bip39", checks: [{ state: "ok" }] });
    expect(identify(text("abandon ".repeat(12)))).toMatchObject({ id: "bip39", checks: [{ state: "warn" }] });
  });
  it("does not invent a format, and survives any cut", () => {
    for (const b of [new Uint8Array(), new Uint8Array(5000), text("hello"), text("{}"), text("[1]"), Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919) % 251)]) expect(identify(b).id).toBe("unknown");
    for (const b of [bdb(1, 512), sqlite("f9beb4d9", 1), text(JSON.stringify(WEB3.pbkdf2)), un("504b0304"), un("0a166f7267")]) for (let n = 0; n < Math.min(b.length, 600); n += 3) expect(() => identify(b.subarray(0, n))).not.toThrow();
  });
});

describe("report", () => {
  it("contains none of the secrets, whatever was opened or typed", () => {
    const secrets = [ABOUT, "abandon", WIF, WIF2, ...B38, "testpassword", "TREZOR", WEB3.scrypt.crypto.ciphertext, WEB3.scrypt.crypto.mac];
    const files = [ABOUT, WIF, B38[0], JSON.stringify(WEB3.scrypt), `# Wallet dump created by ${ABOUT} v1.0\n${WIF2}`, JSON.stringify({ seed_version: 17, wallet_type: "testpassword", keystore: { seed: ABOUT } }), `pkh(${WIF2})`];
    for (const f of files) for (const path of [null, "m/84'/0'/0'/0/0"]) {
      const out = report({ at: new Date(0), file: { found: identify(text(f)), size: f.length, sha256: "00" }, phrase: { valid: true, words: 12 }, address: { address: "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu", path, tried: 40 }, password: { right: false } });
      for (const s of secrets) expect(out.includes(s), `${s.slice(0, 6)}... in the report of ${identify(text(f)).id}`).toBe(false);
      expect(out).toContain("NEXT STEPS");
    }
  });
  it("has a guide for every format", () => expect(Object.values(GUIDES).every((g) => g.steps.length)).toBe(true));
});

describe("built document", () => {
  let lab: Awaited<ReturnType<typeof buildLab>>;
  beforeAll(async () => { lab = await buildLab(); });
  it("has nothing that can connect, store or log", () => {
    const { script, html } = lab;
    for (const word of ["fetch(", "XMLHttpRequest", "WebSocket", "EventSource", "sendBeacon", "RTCPeerConnection", "WebTransport", "import(", "importScripts", "new Worker", "serviceWorker", "localStorage", "sessionStorage", "indexedDB", "document.cookie", "caches.", "console.", "eval(", "new Function", "postMessage", "location", "history.", "window.open", "innerHTML", "insertAdjacentHTML", "document.write", ".src="]) expect(script.includes(word), word).toBe(false);
    const markup = html.replace(script, "").replace(lab.style, "");
    expect(markup).not.toMatch(/\b(src|href|action|srcset|data|poster|ping)\s*=|<link|<iframe|<img|<object|<form|type="submit"|\sstyle=|\son[a-z]+=/i);
    expect(lab.style).not.toMatch(/url\(|@import/i);
    // The only links in the code are the official sites, shown as text to copy.
    const known = new Set(Object.values(GUIDES).flatMap((g) => g.sites));
    for (const u of script.match(/https?:\/\/[^"'`\s]+/g) ?? []) expect(known.has(u), u).toBe(true);
    // The one use of href is the report, a blob made by the page itself.
    expect(script.match(/\.href=[^;,]+/g)).toHaveLength(1); expect(script).toContain("createObjectURL");
  });
  it("carries a closed policy with the hashes of its own script and style", () => {
    const script = /<script>([\s\S]*)<\/script>/.exec(lab.html)![1], style = /<style>([\s\S]*?)<\/style>/.exec(lab.html)![1];
    const h = (s: string) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
    expect(lab.html).toContain(`content="default-src 'none'; script-src ${h(script)}; style-src ${h(style)}; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"`);
    expect(lab.html.indexOf("Content-Security-Policy")).toBeLessThan(lab.html.indexOf("<style>"));
    expect(lab.html).not.toMatch(/%[A-Z_]+%/);
  });
  it("is the same every time, and its fields are not remembered", async () => {
    expect((await buildLab()).sha256).toBe(lab.sha256);
    for (const tag of lab.html.match(/<(input|textarea)[^>]*>/g)!) expect(tag).toContain('autocomplete="off"');
    for (const id of ["phrase", "passphrase", "address", "password"]) expect(new RegExp(`<[^>]*id="${id}"[^>]*>`).exec(lab.html)![0]).toContain('spellcheck="false"');
  });
});

describe("a file is not a way of trying a list", () => {
  const A = "abandon ".repeat(11);
  it("several phrases are counted, and nothing says whether one of them is valid", () => {
    const right = identify(text(`${A}zoo\n${A}zebra\n${A}about`)), wrong = identify(text(`${A}zoo\n${A}zebra\n${A}abandon`));
    expect(right).toEqual(wrong);
    expect(right.checks).toHaveLength(1); expect(right.checks[0].text).toContain("a phrase: 3");
    expect(identify(text(`${ABOUT}\n${ABOUT}`)).name).toBe("Recovery phrase in a text file");
    const LONG = "void come effort suffer camp survey warrior heavy shoot primary clutch crush\nopen amazing screen patrol group space point ten exist slush involve unfold"; // a BIP39 vector in two lines
    expect(identify(text(LONG)).checks[0].state).toBe("ok");
  });
  it("several keys, the same", () => {
    const a = `5${"K".repeat(50)}`, b = `5${"J".repeat(50)}`;
    expect(identify(text(`${a}\n${WIF}`))).toEqual(identify(text(`${a}\n${b}`)));
    expect(identify(text(a)).id).toBe("unknown");
  });
  it("a program is not a descriptor", () => { expect(identify(text("const x = multi(sources,options);\nshow(pk(table.primaryKey))")).id).toBe("unknown"); });
});

it("phrase to address, Ethereum: common/tests/fixtures/ethereum/getaddress.json of the Trezor firmware", () => { expect(at(ALL, "0x73d0385F4d8E00C5e6504C6030F47BF6212736A8")).toBe("m/44'/60'/0'/0/0"); });
