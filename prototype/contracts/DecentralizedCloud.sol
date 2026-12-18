// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title DecentralizedCloud
 * @notice Append-only batched CID provenance ledger anchored by an authorized operator.
 * @dev Cryptographic auditability applies to CID ledger immutability; off-chain execution
 *      correctness requires orthogonal ZK/fraud-proof or TEE verification.
 */
contract DecentralizedCloud {
    string[] public ipfsCIDs;
    address public immutable operator;
    uint256 public constant MAX_BATCH_SIZE = 64;

    event CIDPosted(string cid);
    event BatchAnchored(uint256 indexed batchSize, uint256 indexed totalStored);

    constructor() {
        operator = msg.sender;
    }

    modifier onlyOperator() {
        require(msg.sender == operator, "only operator");
        _;
    }

    function postBlock(string[] memory _ipfsCIDs) external onlyOperator {
        require(_ipfsCIDs.length > 0 && _ipfsCIDs.length <= MAX_BATCH_SIZE, "invalid batch size");
        for (uint256 i = 0; i < _ipfsCIDs.length; i++) {
            ipfsCIDs.push(_ipfsCIDs[i]);
            emit CIDPosted(_ipfsCIDs[i]);
        }
        emit BatchAnchored(_ipfsCIDs.length, ipfsCIDs.length);
    }

    function getIPFSCIDCount() external view returns (uint256) {
        return ipfsCIDs.length;
    }

    function getIPFSCIDs(uint256 offset, uint256 limit) external view returns (string[] memory) {
        require(offset < ipfsCIDs.length, "offset out of bounds");
        uint256 end = offset + limit;
        if (end > ipfsCIDs.length) {
            end = ipfsCIDs.length;
        }
        uint256 size = end - offset;
        string[] memory result = new string[](size);
        for (uint256 i = 0; i < size; i++) {
            result[i] = ipfsCIDs[offset + i];
        }
        return result;
    }
}
