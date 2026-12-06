// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract RepaymentContract is
    Ownable,
    EIP712,
    ReentrancyGuard
{
    using SafeERC20 for IERC20;

    // USDC uses 6 decimal places.

    uint256 public constant TOTAL_DEBT = 20_000 * 1e6;
    uint256 public constant TOTAL_WEEKS = 26;
    uint256 public constant DURATION = 26 weeks;

    IERC20 public immutable usdc;

    address public immutable paymentRecipient;
    address public collectionSigner;

    bytes32 private constant COLLECTION_TYPEHASH =
        keccak256(
            "Collection(bytes32 agreementId,address wallet,uint256 amount,uint256 globalTotalBefore,uint256 globalTotalAfter,uint256 installmentNumber,uint256 nonce,uint256 deadline,bytes32 authorizationId)"
        );

    struct Agreement {
        address borrower;
        uint256 startTime;
        uint256 totalPaidOnChain;
        bool active;
    }

    mapping(bytes32 => Agreement) public agreements;

    // Wallets must be approved for each agreement.

    mapping(bytes32 => mapping(address => bool))
        public authorizedWallets;

    mapping(bytes32 => mapping(address => bool))
        public pendingWallets;

    // Replay protection.

    mapping(bytes32 => bool) public usedAuthorizationIds;

    mapping(bytes32 => mapping(address => mapping(uint256 => bool)))
        public usedNonces;

    event AgreementAccepted(
        bytes32 indexed agreementId,
        address indexed borrower,
        uint256 startTime
    );

    event WalletProposed(
        bytes32 indexed agreementId,
        address indexed wallet
    );

    event WalletAuthorized(
        bytes32 indexed agreementId,
        address indexed wallet
    );

    event WalletRevoked(
        bytes32 indexed agreementId,
        address indexed wallet
    );

    event AgreementCancelled(
        bytes32 indexed agreementId
    );

    event RepaymentCollected(
        bytes32 indexed agreementId,
        address indexed wallet,
        uint256 amount,
        uint256 globalTotalAfter
    );

    event CollectionSignerUpdated(address signer);

    constructor(
        address _usdc,
        address _recipient,
        address _collectionSigner
    )
        Ownable(msg.sender)
        EIP712("RepaymentContract", "1")
    {
        require(_usdc != address(0), "Invalid USDC");
        require(_recipient != address(0), "Invalid recipient");
        require(
            _collectionSigner != address(0),
            "Invalid signer"
        );

        usdc = IERC20(_usdc);
        paymentRecipient = _recipient;
        collectionSigner = _collectionSigner;
    }

    // =========================================
    // BORROWER ACCEPTS AGREEMENT
    // =========================================

    function acceptAgreement(
        bytes32 agreementId,
        uint256 startTime
    ) external {
        require(
            agreementId != bytes32(0),
            "Invalid agreement ID"
        );

        require(
            agreements[agreementId].borrower == address(0),
            "Agreement already exists"
        );

        require(
            startTime >= block.timestamp,
            "Start time must be future"
        );

        agreements[agreementId] = Agreement({
            borrower: msg.sender,
            startTime: startTime,
            totalPaidOnChain: 0,
            active: true
        });

        authorizedWallets[agreementId][msg.sender] = true;

        emit AgreementAccepted(
            agreementId,
            msg.sender,
            startTime
        );

        emit WalletAuthorized(
            agreementId,
            msg.sender
        );
    }

    // =========================================
    // BORROWER ADDS ANOTHER WALLET
    // =========================================

    function proposeWallet(
        bytes32 agreementId,
        address wallet
    ) external {
        Agreement storage agreement =
            agreements[agreementId];

        require(agreement.active, "Agreement inactive");

        require(
            msg.sender == agreement.borrower,
            "Only borrower"
        );

        require(wallet != address(0), "Invalid wallet");

        require(
            !authorizedWallets[agreementId][wallet],
            "Already authorized"
        );

        pendingWallets[agreementId][wallet] = true;

        emit WalletProposed(
            agreementId,
            wallet
        );
    }

    // The additional wallet must accept its authorization.

    function acceptWallet(
        bytes32 agreementId
    ) external {
        Agreement storage agreement =
            agreements[agreementId];

        require(agreement.active, "Agreement inactive");

        require(
            pendingWallets[agreementId][msg.sender],
            "No pending authorization"
        );

        pendingWallets[agreementId][msg.sender] = false;

        authorizedWallets[agreementId][msg.sender] = true;

        emit WalletAuthorized(
            agreementId,
            msg.sender
        );
    }

    // =========================================
    // REVOKE WALLET
    // =========================================

    function revokeWallet(
        bytes32 agreementId,
        address wallet
    ) external {
        Agreement storage agreement =
            agreements[agreementId];

        require(agreement.active, "Agreement inactive");

        require(
            wallet != agreement.borrower,
            "Borrower wallet cannot be removed"
        );

        require(
            msg.sender == agreement.borrower ||
            msg.sender == wallet,
            "Not authorized"
        );

        authorizedWallets[agreementId][wallet] = false;
        pendingWallets[agreementId][wallet] = false;

        emit WalletRevoked(
            agreementId,
            wallet
        );
    }

    // =========================================
    // ADMIN COLLECTION
    // =========================================

    function collectInstallment(
        bytes32 agreementId,
        address wallet,
        uint256 amount,
        uint256 globalTotalBefore,
        uint256 globalTotalAfter,
        uint256 installmentNumber,
        uint256 nonce,
        uint256 deadline,
        bytes32 authorizationId,
        bytes calldata signature
    )
        external
        onlyOwner
        nonReentrant
    {
        require(
            block.timestamp <= deadline,
            "Authorization expired"
        );

        require(
            authorizationId != bytes32(0),
            "Invalid authorization ID"
        );

        require(
            !usedAuthorizationIds[authorizationId],
            "Authorization already used"
        );

        require(
            !usedNonces[agreementId][wallet][nonce],
            "Nonce already used"
        );

        Agreement storage agreement =
            agreements[agreementId];

        require(agreement.active, "Agreement inactive");

        require(
            authorizedWallets[agreementId][wallet],
            "Wallet not authorized"
        );

        require(
            block.timestamp >= agreement.startTime,
            "Repayment not started"
        );

        require(
            block.timestamp <
                agreement.startTime + DURATION,
            "Agreement expired"
        );

        require(amount > 0, "Invalid amount");

        require(
            agreement.totalPaidOnChain + amount <= TOTAL_DEBT,
            "Chain repayment limit exceeded"
        );

        // Check the global total signed by the backend.

        require(
            globalTotalBefore >= agreement.totalPaidOnChain,
            "Invalid global starting total"
        );

        require(
            globalTotalAfter == globalTotalBefore + amount,
            "Incorrect global total"
        );

        require(
            globalTotalAfter <= TOTAL_DEBT,
            "Global debt limit exceeded"
        );

        // Determine the current installment.

        uint256 elapsedWeeks =
            (block.timestamp - agreement.startTime) / 1 weeks;

        uint256 currentInstallment = elapsedWeeks + 1;

        require(
            currentInstallment <= TOTAL_WEEKS,
            "Repayment period ended"
        );

        require(
            installmentNumber == currentInstallment,
            "Incorrect installment number"
        );

        // Maximum cumulative repayment currently due.

        uint256 cumulativeDue =
            (TOTAL_DEBT * currentInstallment) / TOTAL_WEEKS;

        require(
            globalTotalBefore < cumulativeDue,
            "No installment currently due"
        );

        require(
            globalTotalAfter <= cumulativeDue,
            "Exceeds amount currently due"
        );

        // Verify backend authorization.

        bytes32 structHash = keccak256(
            abi.encode(
                COLLECTION_TYPEHASH,
                agreementId,
                wallet,
                amount,
                globalTotalBefore,
                globalTotalAfter,
                installmentNumber,
                nonce,
                deadline,
                authorizationId
            )
        );

        bytes32 digest =
            _hashTypedDataV4(structHash);

        address recovered =
            ECDSA.recover(digest, signature);

        require(
            recovered == collectionSigner,
            "Invalid collection signature"
        );

        // Mark authorization as used.

        usedAuthorizationIds[authorizationId] = true;

        usedNonces[agreementId][wallet][nonce] = true;

        // Update local accounting.

        agreement.totalPaidOnChain += amount;

        // Collect only the authorized amount.

        usdc.safeTransferFrom(
            wallet,
            paymentRecipient,
            amount
        );

        emit RepaymentCollected(
            agreementId,
            wallet,
            amount,
            globalTotalAfter
        );
    }

    // =========================================
    // CANCEL AGREEMENT
    // =========================================

    function cancelAgreement(
        bytes32 agreementId
    ) external {
        Agreement storage agreement =
            agreements[agreementId];

        require(
            agreement.borrower == msg.sender,
            "Only borrower"
        );

        require(
            agreement.active,
            "Agreement inactive"
        );

        agreement.active = false;

        emit AgreementCancelled(agreementId);
    }

    // =========================================
    // UPDATE BACKEND SIGNER
    // =========================================

    function updateCollectionSigner(
        address newSigner
    ) external onlyOwner {
        require(
            newSigner != address(0),
            "Invalid signer"
        );

        collectionSigner = newSigner;

        emit CollectionSignerUpdated(newSigner);
    }

    // =========================================
    // AGREEMENT INFORMATION
    // =========================================

    function getAgreement(
        bytes32 agreementId
    )
        external
        view
        returns (
            address borrower,
            uint256 startTime,
            uint256 totalPaidOnChain,
            bool active
        )
    {
        Agreement memory agreement =
            agreements[agreementId];

        return (
            agreement.borrower,
            agreement.startTime,
            agreement.totalPaidOnChain,
            agreement.active
        );
    }

    function getWalletAuthorization(
        bytes32 agreementId,
        address wallet
    ) external view returns (bool) {
        return authorizedWallets[agreementId][wallet];
    }

    function getOutstandingOnChain(
        bytes32 agreementId
    ) external view returns (uint256) {
        return TOTAL_DEBT -
            agreements[agreementId].totalPaidOnChain;
    }
}