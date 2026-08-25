export function formatCents(cents: number): string {
  assertCents(cents);
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const grouped = dollars.toLocaleString("en-US");
  return `${sign}$${grouped}.${rem.toString().padStart(2, "0")}`;
}

export function assertCents(cents: number): void {
  if (!Number.isInteger(cents)) {
    throw new Error(`Money values must be integer cents, got ${cents}`);
  }
}

/** micro-USD integer helpers for LLM cost accounting */
export function costMicroUsd(tokensIn: number, tokensOut: number, priceInPerMTok: number, priceOutPerMTok: number): number {
  const inMicro = (tokensIn * priceInPerMTok) / 1_000_000;
  const outMicro = (tokensOut * priceOutPerMTok) / 1_000_000;
  return Math.round(inMicro + outMicro);
}

export function formatMicroUsd(micro: number): string {
  const usd = micro / 1_000_000;
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  if (usd >= 0.01) return `$${usd.toFixed(4)}`;
  if (usd > 0) {
    const s = usd.toFixed(7).replace(/(\.\d*[1-9])0+$/, "$1");
    return `$${s}`;
  }
  return "$0";
}
