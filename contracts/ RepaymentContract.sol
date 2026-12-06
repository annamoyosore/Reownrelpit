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

    uint256 public constant TOTAL_DEBT = 20_000e6;
    uint256 public constant TOTAL_WEEKS = 26;
    uint256 public constant DURATION = 26 weeks;

    IERC20 public immutable usdc;

    address public collectionSigner;
    address public immutable paymentRecipient;

    bytes32 private constant COLLECTION_TYPEHASH =
        keccak256(
            "Collection(bytes32 agreementId,address wallet,uint256 amount,uint256 globalTotalAfter,uint256 nonce,uint256 deadline)"
        );

    struct Agreement {
        uint256 startTime;
        uint256 totalPaid;
        bool active;
    }

    mapping(bytes32 => mapping(address => Agreement))
        public agreements;

    mapping(address => bool)
        public authorizedWallets;

    mapping(bytes32 => bool)
        public usedAuthorizations;

    event AgreementAccepted(
        bytes32 indexed agreementId,
        address indexed wallet
    );

    event WalletAuthorized(address indexed wallet);

    event WalletRevoked(address indexed wallet);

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
        require(_collectionSigner != address(0), "Invalid signer");

        usdc = IERC20(_usdc);
        paymentRecipient = _recipient;
        collectionSigner = _collectionSigner;
    }

    // Borrower authorizes this wallet for repayment.

    function authorizeWallet() external {
        authorizedWallets[msg.sender] = true;

        emit WalletAuthorized(msg.sender);
    }

    // Borrower can revoke wallet authorization.

    function revokeWallet() external {
        authorizedWallets[msg.sender] = false;

        emit WalletRevoked(msg.sender);
    }

    // Borrower accepts the repayment agreement.

    function acceptAgreement(
        bytes32 agreementId,
        uint256 startTime
    ) external {
        require(
            authorizedWallets[msg.sender],
            "Wallet not authorized"
        );

        require(
            agreements[agreementId][msg.sender].startTime == 0,
            "Agreement already exists"
        );

        require(
            startTime >= block.timestamp,
            "Invalid start time"
        );

        agreements[agreementId][msg.sender] = Agreement({
            startTime: startTime,
            totalPaid: 0,
            active: true
        });

        emit AgreementAccepted(
            agreementId,
            msg.sender
        );
    }

    // Admin initiates a collection.
    // Backend signature authorizes the specific collection.

    function collectInstallment(
        bytes32 agreementId,
        address wallet,
        uint256 amount,
        uint256 globalTotalAfter,
        uint256 nonce,
        uint256 deadline,
        bytes32 authorizationId,
        bytes calldata signature
    ) external onlyOwner nonReentrant {

        require(block.timestamp <= deadline, "Authorization expired");

        require(
            !usedAuthorizations[authorizationId],
            "Authorization already used"
        );

        require(
            authorizedWallets[wallet],
            "Wallet not authorized"
        );

        Agreement storage agreement =
            agreements[agreementId][wallet];

        require(agreement.active, "Agreement inactive");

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
            agreement.totalPaid + amount <= TOTAL_DEBT,
            "Agreement limit exceeded"
        );

        require(
            globalTotalAfter <= TOTAL_DEBT,
            "Global debt limit exceeded"
        );

        require(
            globalTotalAfter >= amount,
            "Invalid global total"
        );

        uint256 elapsedWeeks =
            (block.timestamp - agreement.startTime) / 1 weeks;

        uint256 installmentNumber = elapsedWeeks + 1;

        require(
            installmentNumber <= TOTAL_WEEKS,
            "No installments remaining"
        );

        uint256 expectedPaid =
            (TOTAL_DEBT * installmentNumber) / TOTAL_WEEKS;

        uint256 maxInstallment =
            expectedPaid - agreement.totalPaid;

        require(
            amount <= maxInstallment,
            "Exceeds installment due"
        );

        bytes32 structHash = keccak256(
            abi.encode(
                COLLECTION_TYPEHASH,
                agreementId,
                wallet,
                amount,
                globalTotalAfter,
                nonce,
                deadline
            )
        );

        bytes32 digest = _hashTypedDataV4(structHash);

        address recovered =
            ECDSA.recover(digest, signature);

        require(
            recovered == collectionSigner,
            "Invalid collection signature"
        );

        usedAuthorizations[authorizationId] = true;

        agreement.totalPaid += amount;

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

    // Admin can update the backend signing address.

    function updateCollectionSigner(
        address newSigner
    ) external onlyOwner {

        require(newSigner != address(0), "Invalid signer");

        collectionSigner = newSigner;

        emit CollectionSignerUpdated(newSigner);
    }

    // Borrower can terminate their agreement.

    function cancelAgreement(
        bytes32 agreementId
    ) external {

        Agreement storage agreement =
            agreements[agreementId][msg.sender];

        require(agreement.active, "Agreement inactive");

        agreement.active = false;
    }

    function getAgreement(
        bytes32 agreementId,
        address wallet
    )
        external
        view
        returns (
            uint256 startTime,
            uint256 totalPaid,
            bool active
        )
    {
        Agreement memory agreement =
            agreements[agreementId][wallet];

        return (
            agreement.startTime,
            agreement.totalPaid,
            agreement.active
        );
    }
}