require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");

module.exports = {
  solidity: {
    version: "0.8.28",
    settings: {
      evmVersion: "cancun", // OpenZeppelin v5 terbaru memakai mcopy (butuh Cancun)
      optimizer: { enabled: true, runs: 200 }
    }
  }
};