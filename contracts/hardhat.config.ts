// Compiles with the solc-js in node_modules, so no compiler download is needed.
import "@nomicfoundation/hardhat-toolbox";
import {subtask, type HardhatUserConfig} from "hardhat/config";
import {TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD} from "hardhat/builtin-tasks/task-names";
import path from "path";

const SOLC = "0.8.28";
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args: {solcVersion: string}, _hre, runSuper) =>
  args.solcVersion !== SOLC ? runSuper() : {
    compilerPath: path.join(__dirname, "node_modules", "solc", "soljson.js"),
    isSolcJs: true,
    version: SOLC,
    longVersion: (require("solc") as {version(): string}).version(),
  });

const config: HardhatUserConfig = {
  solidity: {version: SOLC, settings: {optimizer: {enabled: true, runs: 200}, evmVersion: "cancun", viaIR: true}},
  networks: {hardhat: {chainId: Number(process.env.CHAIN_ID ?? 31337)}}, // CHAIN_ID=84532 npx hardhat node: a local stand-in for Base Sepolia
  mocha: {timeout: 300_000},
};
export default config;
