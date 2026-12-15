/**
 * Publicly documented special addresses. They can never be spent or are protocol artefacts, so they
 * are kept out of the dormancy rankings. Keep this list short and certain.
 */
export const LABELS: Record<string, Record<string, string>> = {
  bitcoin: {
    "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa": "Genesis block address",
    "1BitcoinEaterAddressDontSendf59kuE": "Burn address",
    "1111111111111111111114oLvT2": "Burn address",
    "1CounterpartyXXXXXXXXXXXXXXXUWLpVr": "Burn address (Counterparty)",
  },
  ethereum: {
    "0x0000000000000000000000000000000000000000": "Null address",
    "0x000000000000000000000000000000000000dead": "Burn address",
  },
};
