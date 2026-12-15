/** All money arithmetic is done on integers. Floating point never touches a balance. */

const PRICE_SCALE = 10;

/** "1234.5" -> integer scaled by 10^scale. Accepts exponent notation as printed by JSON numbers. */
export function parseDecimal(text: string, scale: number): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text.trim());
  if (!m) throw new Error(`Not a decimal number: ${text}`);
  const [, sign, int, frac = "", exp = "0"] = m;
  const shift = scale - frac.length + Number(exp);
  const digits = BigInt(int + frac);
  const abs = shift >= 0 ? digits * 10n ** BigInt(shift) : digits / 10n ** BigInt(-shift);
  return sign ? -abs : abs;
}

export function formatUnits(value: bigint | string, decimals: number, maxFraction = decimals): string {
  const v = BigInt(value);
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(decimals + 1, "0");
  const int = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).slice(0, maxFraction).replace(/0+$/, "");
  return (neg ? "-" : "") + int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (decimals && frac ? `.${frac}` : "");
}

/** Value of `amount` base units at `price`, truncated to cents, as a decimal string. */
export function valueOf(amount: bigint, decimals: number, price: string): string {
  const scaled = amount * parseDecimal(price, PRICE_SCALE);
  const cents = scaled / 10n ** BigInt(decimals + PRICE_SCALE - 2);
  const s = cents.toString().padStart(3, "0");
  return `${s.slice(0, -2)}.${s.slice(-2)}`;
}
