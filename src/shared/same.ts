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

/** Someone who needs a photo. The same person can be a candidate and the governor in office, so there can be more than one label. */
export interface Person { name: string; party: string; where: string; labels: string[] }
const TITLES = new Set("img image photo picture pic passport portrait official copy final edited cropped new candidate senator sen governor gov hon honourable honorable dr chief alhaji alh barr barrister engr prof prince princess pastor rev mr mrs ms jpg jpeg png webp".split(" "));
const nameWords = (s: string) => (s.normalize("NFKD").replace(/[\u0300-\u036f'’`]/g, "").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").toLowerCase().match(/\p{L}+/gu) ?? []);
/** Whose photo a file is, going by its name. No guessing: every word has to fit, and only one person may fit. */
export function whosePhoto(file: string, people: Person[]): Person | null {
  const parties = new Set(people.map((p) => p.party.toLowerCase()).filter(Boolean)), all = nameWords(file.replace(/\.[a-z0-9]+$/i, ""));
  const party = all.filter((w) => parties.has(w)), said = [...new Set(all.filter((w) => !TITLES.has(w) && !parties.has(w)))];
  if (said.length < 2) return null;
  const fits = people.filter((p) => { const n = new Set(nameWords(p.name)); return said.every((w) => n.has(w)) && (!party.length || party.includes(p.party.toLowerCase())); });
  const exact = fits.filter((p) => new Set(nameWords(p.name)).size === said.length), one = exact.length ? exact : fits;
  return one.length === 1 ? one[0]! : null;
}
