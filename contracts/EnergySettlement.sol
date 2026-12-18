// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title EnergySettlement
 * @notice The TOKENIZED function (C*) of the "SolarTrade" P2P solar-energy
 *         trading application.
 *
 * App pipeline (see prototype/energyApp.js):
 *   A: validateMeterData   (Web2)  standing charge
 *   B: computeNetExport    (Web2)  net export (kWh) -> amount
 *   C: settleEnergyTrade   (Web2)  P2P payment   <-- TOKENIZED as this contract (C*)
 *   D: applyGridServiceFee (Web2)  grid wheeling fee
 *   E: applyVAT            (Web2)  value-added tax
 *
 * The tokenized function C* is the P2P settlement: it computes the payment for
 * a solar trade using a market price and records the trade immutably on-chain.
 * It maintains its OWN state (total settled volume and amount), independent of
 * the Web2 chain, and every call is a transaction verifiable on Etherscan.
 */
contract EnergySettlement {
    /* ── On-chain state of the tokenized function (independent of Web2) ── */
    uint256 public totalSettledAmount;  // cumulative P2P payment (currency units)
    uint256 public totalVolumeKwh;      // cumulative energy settled (kWh)
    uint256 public tradeCount;          // number of settled trades
    address public immutable operator;  // permitted to settle trades

    /* ── Events (visible on Etherscan) ── */
    event TradeSettled(uint256 volumeKwh, uint256 pricePerKwh, uint256 payment, uint256 timestamp);
    event StateChanged(uint256 totalSettledAmount, uint256 totalVolumeKwh, uint256 tradeCount);

    constructor() {
        operator = msg.sender;
    }

    modifier onlyOperator() {
        require(msg.sender == operator, "only operator");
        _;
    }

    /**
     * C* — the tokenized P2P energy-trade settlement function.
     * @param netExportKwh  net exported energy in the trade (kWh, Web2-computed)
     * @param marketPrice   agreed P2P market price (currency units per kWh)
     * @return payment      the settlement amount for this trade
     */
    function settleEnergyTrade(uint256 netExportKwh, uint256 marketPrice)
        external
        onlyOperator
        returns (uint256 payment)
    {
        require(netExportKwh > 0, "no export");
        payment = netExportKwh * marketPrice;

        totalSettledAmount += payment;
        totalVolumeKwh += netExportKwh;
        tradeCount++;

        emit TradeSettled(netExportKwh, marketPrice, payment, block.timestamp);
        emit StateChanged(totalSettledAmount, totalVolumeKwh, tradeCount);
        return payment;
    }

    /* ── Viewers (auto-generated getters also exist for the public state vars) ── */
    function settledAmount() external view returns (uint256) { return totalSettledAmount; }
    function settledVolume() external view returns (uint256) { return totalVolumeKwh; }
}
