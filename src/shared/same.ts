/** Spots a question that has been asked before, even with other capitals, signs or small words. */
const SMALL = new Set("will would the a an of in on by be is are to at for and or it its this that with who which what when does do did has have".split(" "));
const ROOT: Record<string, string> = {wins: "win", winner: "win", won: "win", winning: "win", elections: "election", prices: "price", rains: "rain", raining: "rain"};
function words(title: string): string[] {
  const t = title.normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase().replace(/(\d)[, ](?=\d{3}(?!\d))/g, "$1");
  return (t.match(/\d+(?:\.\d+)?|[\p{L}]+/gu) ?? []).map((w) => ROOT[w] ?? w).filter((w) => !SMALL.has(w));
}
/** "same": the same question. "near": so close that a person should look. A different number, date or name makes it another question. */
export function alike(a: string, b: string): "same" | "near" | "" {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return "";
  if (x.join(" ") === y.join(" ")) return "same";
  const X = new Set(x), Y = new Set(y), number = (s: Set<string>) => [...s].filter((w) => /^\d/.test(w)).sort().join();
  if (number(X) !== number(Y)) return "";
  const both = [...X].filter((w) => Y.has(w)).length;
  return both / (X.size + Y.size - both) >= 0.8 ? "near" : "";
}
