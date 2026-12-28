// Writes what the site needs to talk to the contract, deploy it and verify it.
const fs = require("fs"), path = require("path");
const a = require("./artifacts/contracts/CredivoteMarket.sol/CredivoteMarket.json");
const dbg = require("./artifacts/contracts/CredivoteMarket.sol/CredivoteMarket.dbg.json");
const info = require(path.join(__dirname, "artifacts/contracts/CredivoteMarket.sol", dbg.buildInfo));
const out = path.join(__dirname, "..", "src", "contract");
fs.mkdirSync(out, {recursive: true});
fs.writeFileSync(path.join(out, "artifact.json"), JSON.stringify({abi: a.abi, bytecode: a.bytecode}));
fs.mkdirSync(path.join(__dirname, "..", "public"), {recursive: true});
// Only the files this contract uses. Explorers take this file as it is; the compiler version is SOLC in src/worker/verify.ts.
const need = new Set(Object.keys(JSON.parse(info.output.contracts["contracts/CredivoteMarket.sol"].CredivoteMarket.metadata).sources));
const input = {...info.input, sources: Object.fromEntries(Object.entries(info.input.sources).filter(([k]) => need.has(k)))};
fs.writeFileSync(path.join(__dirname, "..", "public", "verify.json"), JSON.stringify(input));
console.log("bytes", (a.deployedBytecode.length - 2) / 2);
// The vault: Gnosis Conditional Tokens, exactly as its authors built it.
const vault = require("./vendor/ConditionalTokens.json");
fs.writeFileSync(path.join(out, "vault.json"), JSON.stringify({abi: vault.abi.filter((x) => ["safeTransferFrom", "safeBatchTransferFrom", "redeemPositions", "payoutDenominator", "balanceOf"].includes(x.name)), bytecode: vault.bytecode}));
