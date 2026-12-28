export const CATEGORIES = ["Sports", "Politics", "Crypto", "Finance", "Geopolitics", "Tech", "Culture", "Economy", "Weather", "Random"] as const;
export type Category = (typeof CATEGORIES)[number];
/** Fee rate in basis points: fee = shares x rate x price x (1 - price). Same model and levels as Polymarket. */
export const FEE_RATES: Record<Category, number> = {Politics: 400, Sports: 500, Economy: 400, Crypto: 700, Culture: 500, Random: 500, Finance: 400, Geopolitics: 400, Tech: 400, Weather: 500};
export const YES = 1, NO = 2, VOID = 3;

export interface ChainState { id: number; yes: number; no: number; volume: number; fees: number; closeTime: number; rate: number; proposed: number; round: number; readyAt: number; result: number; held: number }
export interface MarketView {
  id: number; label: string; yes: number; no: number; volume: number; result: number;
  p: number; change: number; chain: ChainState | null; cp: number | null; cchange: number;
}
export interface EventView {
  id: number; title: string; category: Category; icon: string; rules: string; source: string;
  closesAt: number; /** When the result is expected, or 0. Only information: nothing happens by itself. */ due: number; createdAt: number; multi: boolean; featured: boolean; hidden: boolean; done: boolean; /** Buying is stopped for now. Selling still works. */ paused: boolean;
  keywords: string; state: string; /** A photo staff added, or empty. */ image: string; markets: MarketView[];
}
export interface NewsView { id: number; title: string; url: string; source: string; at: number; category: string; pinned: boolean; hidden?: boolean; eventId: number | null; image: string }
/** The top of the home page, written by staff. */
export interface Banner { top: string; title: string; text: string; button: string; to: string; image: string }
export interface Front { banners: Banner[]; count: {title: string; at: number} | null }
export const FRONT: Front = {banners: [{top: "What's happening in Nigeria", title: "Predict. Stake. Win.", text: "Football, the naira, music, the weather, elections. Pick a side and win if you're right.", button: "Explore questions", to: "/?s=All", image: ""}], count: null};
/** The first card while the site is about the elections only. */
export const ELECTION_FRONT: Front = {banners: [{top: "Nigeria decides 2027", title: "Who will be president?", text: "Back your candidate with your prediction. If you're right, you win.", button: "Pick your candidate", to: "/candidates", image: ""}], count: null};
export interface Stats { traders: number; today: number; /** Open Senate questions. They are kept off the home page. */ seats?: number }
export interface Config { real: boolean; /** USDC trading is not offered in the visitor's country. */ blocked: boolean; paused: boolean; chainId: number; contract: string; start: number; daily: number; /** "all" shows every subject. Anything else: the elections only. */ focus: string }
export interface Me { id: number; name: string; wallet: string | null; staff: boolean; balance: number; dailyAt: number; positions: Position[] }
export interface Position { market: number; yes: number; no: number; spent: number; got: number }
export interface Staff { address: string; owner: boolean; creator: boolean; approver: boolean; name: string }
export interface CommentView { id: number; userId: number; name: string; text: string; at: number; market: number | null; yes: number; no: number }
export interface Holder { market: number; side: "yes" | "no"; userId: number; name: string; shares: number }
export interface Act { id: number; userId: number; name: string; event: number; title: string; icon: string; market: number; label: string; yes: number; buy: number; amount: number; shares: number; at: number }
export interface Leader { id: number; name: string; profit: number; volume: number; questions: number }
export interface Profile { id: number; name: string; joined: number; profit: number; volume: number; questions: number; best: number; days: {day: number; profit: number}[]; open: {event: number; market: number; title: string; icon: string; label: string; yes: number; no: number; worth: number}[]; trades: Act[] }
/** One text for everyone who signs in with a wallet. It names the site, so it is no use on another one. */
export const loginText = (host: string, address: string, nonce: string) => `Credivote Market sign-in\n\nSite: ${host}\nWallet: ${address}\nCode: ${nonce}\n\nThis only proves the wallet is yours. It costs nothing and moves nothing.`;
/** What the contract stores a fingerprint of, so the rules can't be changed after people have traded. */
export const refText = (title: string, label: string, rules: string) => `${title}${label ? ` | ${label}` : ""}\n\n${rules}`;

export const STATES = "Abia,Adamawa,Akwa Ibom,Anambra,Bauchi,Bayelsa,Benue,Borno,Cross River,Delta,Ebonyi,Edo,Ekiti,Enugu,FCT Abuja,Gombe,Imo,Jigawa,Kaduna,Kano,Katsina,Kebbi,Kogi,Kwara,Lagos,Nasarawa,Niger,Ogun,Ondo,Osun,Oyo,Plateau,Rivers,Sokoto,Taraba,Yobe,Zamfara".split(",");
/** Voting day, 16 January 2027, 8am in Nigeria. Trading on the election stops here. */
export const VOTING = Date.UTC(2027, 0, 16, 7) / 1000;
/** INEC took four days to declare a president in 2019 and in 2023. */
export const DECLARED = Date.UTC(2027, 0, 20, 22, 59) / 1000;
/** From INEC's final list. Everyone else on the ballot is covered by "Another candidate". */
export const CANDIDATES = ["Bola Tinubu (APC)", "Atiku Abubakar (ADC)", "Peter Obi (NDC)", "Seyi Makinde (APM)", "Sandy Onor (PDP)"];
/** The other tickets on INEC's final list of 12 September 2026. */
export const OTHERS = ["Adewole Adebayo (SDP)", "Omoyele Sowore (AAC)", "Donald Duke (PRP)", "Sunday Okereke (LP)", "Rufai Omo-Aje (AA)", "Aliyu Abbas-Bin (ADP)", "Kabiru Yusuf (APP)", "Sunday Adenuga (BP)", "Moses Adebisi (DLA)", "Ada Okwori (NDP)", "Nkem Okereke (NRM)", "Peter Ada Agada (YPP)", "Daniel Nwanyanwu (ZLP)"];
/** The photo of an answer, by its name in small letters. One photo serves every question with that answer. */
export type Faces = Record<string, {image: string; credit: string; link: string}>;
export const COURT = "Later court cases, tribunals or protests don't change the result. If INEC cancels the election or declares nobody within 30 days of voting, the question is void.";
const place = (state: string) => (state === "FCT Abuja" ? "the FCT (Abuja)" : `${state} State`);
/** The presidential vote inside one state. "Most votes" there says nothing about who becomes president. */
export const stateQuestion = (state: string) => ({
  title: `Who will get the most votes in ${place(state)}? President 2027`,
  rules: `This is about the presidential election only. The answer is the candidate with the most valid votes in ${place(state)}, in the state result INEC announces for the first round of the 2027 presidential election. It doesn't matter who wins the whole country. If two candidates tie for first place, or INEC announces no result for ${place(state)}, the question is void. ${COURT}`,
  source: "INEC's state result for the presidential election (inecnigeria.org)", keywords: "",
});

// States that vote for a governor on 6 February 2027.
export const GOVERNORS = STATES.filter((s) => !["Anambra", "Bayelsa", "Edo", "Ekiti", "FCT Abuja", "Imo", "Kogi", "Ondo", "Osun"].includes(s));
export const GUBER = Date.UTC(2027, 1, 6, 7) / 1000;
/** The state a governor question is about, or empty. */
export const governorOf = (title: string) => /^(?:Who|Which party) will win the 2027 (.+) governorship election\?$/.exec(title)?.[1] ?? "";
/** The Senate seat a question is about, such as "Abia North", or empty. */
export const seatOf = (title: string) => /^Who will win the (.+) Senate seat in 2027\?$/.exec(title)?.[1] ?? "";
export const seatState = (seat: string) => STATES.find((s) => (seat === "FCT" ? s === "FCT Abuja" : seat.startsWith(`${s} `))) ?? "";
/** Who governs each state now. Their photos are in `faces`, under "governor of" and the state. */
export const SITTING: Record<string, string> = {Abia: "Alex Otti", Adamawa: "Ahmadu Fintiri", "Akwa Ibom": "Umo Eno", Anambra: "Charles Soludo", Bauchi: "Bala Mohammed", Bayelsa: "Douye Diri", Benue: "Hyacinth Alia", Borno: "Babagana Zulum", "Cross River": "Bassey Otu", Delta: "Sheriff Oborevwori", Ebonyi: "Francis Nwifuru", Edo: "Monday Okpebholo", Ekiti: "Biodun Oyebanji", Enugu: "Peter Mbah", "FCT Abuja": "Nyesom Wike", Gombe: "Inuwa Yahaya", Imo: "Hope Uzodimma", Jigawa: "Umar Namadi", Kaduna: "Uba Sani", Kano: "Abba Kabir Yusuf", Katsina: "Dikko Radda", Kebbi: "Nasir Idris", Kogi: "Usman Ododo", Kwara: "AbdulRahman AbdulRazaq", Lagos: "Babajide Sanwo-Olu", Nasarawa: "Abdullahi Sule", Niger: "Umar Bago", Ogun: "Dapo Abiodun", Ondo: "Lucky Aiyedatiwa", Osun: "Ademola Adeleke", Oyo: "Seyi Makinde", Plateau: "Caleb Mutfwang", Rivers: "Siminalayi Fubara", Sokoto: "Ahmed Aliyu", Taraba: "Agbu Kefas", Yobe: "Mai Mala Buni", Zamfara: "Dauda Lawal"};
export const sitting = (state: string) => `governor of ${state}`.toLowerCase();

/** How far the public source code of one contract is. `scan`: passed on to Basescan. */
export interface Source { ok: boolean; job: string; scan: string; err: string }
export interface Proof { contract: string; vault: string; market: Source; safe: Source; tries: number; at: number }
