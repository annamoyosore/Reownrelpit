const { expect } = require("chai");
const { ethers, network } = require("hardhat");

describe("RepaymentContract", function () {
  let usdc;
  let repayment;
  let owner;
  let borrower;
  let secondWallet;
  let recipient;
  let collectionSigner;
  let attacker;

  const TOTAL_DEBT = 20_000n * 1_000_000n;
  const WEEKLY_PAYMENT = 769_230_769n;

  let agreementId;
  let startTime;

  beforeEach(async function () {
    [
      owner,
      borrower,
      secondWallet,
      recipient,
      collectionSigner,
      attacker
    ] = await ethers.getSigners();

    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    usdc = await MockUSDC.deploy();
    await usdc.waitForDeployment();

    const Repayment = await ethers.getContractFactory(
      "RepaymentContract"
    );

    repayment = await Repayment.deploy(
      await usdc.getAddress(),
      recipient.address,
      collectionSigner.address
    );

    await repayment.waitForDeployment();

    agreementId = ethers.keccak256(
      ethers.toUtf8Bytes("agreement-001")
    );

    const latestBlock = await ethers.provider.getBlock("latest");
    startTime = latestBlock.timestamp + 100;

    await repayment.connect(borrower).acceptAgreement(
      agreementId,
      startTime
    );

    await usdc.mint(borrower.address, TOTAL_DEBT);

    await usdc.connect(borrower).approve(
      await repayment.getAddress(),
      TOTAL_DEBT
    );
  });

  async function advanceToStart() {
    await network.provider.send(
      "evm_setNextBlockTimestamp",
      [startTime]
    );

    await network.provider.send("evm_mine");
  }

  async function createSignature({
    wallet = borrower.address,
    amount = WEEKLY_PAYMENT,
    globalBefore = 0n,
    globalAfter = WEEKLY_PAYMENT,
    installment = 1,
    nonce = 1,
    authorizationId,
    deadline = startTime + 3600
  } = {}) {
    const networkInfo = await ethers.provider.getNetwork();

    const domain = {
      name: "RepaymentContract",
      version: "1",
      chainId: networkInfo.chainId,
      verifyingContract: await repayment.getAddress()
    };

    const types = {
      Collection: [
        { name: "agreementId", type: "bytes32" },
        { name: "wallet", type: "address" },
        { name: "amount", type: "uint256" },
        { name: "globalTotalBefore", type: "uint256" },
        { name: "globalTotalAfter", type: "uint256" },
        { name: "installmentNumber", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
        { name: "authorizationId", type: "bytes32" }
      ]
    };

    const value = {
      agreementId,
      wallet,
      amount,
      globalTotalBefore: globalBefore,
      globalTotalAfter: globalAfter,
      installmentNumber: installment,
      nonce,
      deadline,
      authorizationId
    };

    const signature = await collectionSigner.signTypedData(
      domain,
      types,
      value
    );

    return {
      amount,
      globalBefore,
      globalAfter,
      installment,
      nonce,
      deadline,
      authorizationId,
      signature
    };
  }

  async function collect(auth) {
    return repayment.connect(owner).collectInstallment(
      agreementId,
      borrower.address,
      auth.amount,
      auth.globalBefore,
      auth.globalAfter,
      auth.installment,
      auth.nonce,
      auth.deadline,
      auth.authorizationId,
      auth.signature
    );
  }

  it("should accept a repayment agreement", async function () {
    const agreement = await repayment.getAgreement(agreementId);

    expect(agreement.borrower).to.equal(borrower.address);
    expect(agreement.startTime).to.equal(BigInt(startTime));
    expect(agreement.active).to.equal(true);

    expect(
      await repayment.getWalletAuthorization(
        agreementId,
        borrower.address
      )
    ).to.equal(true);
  });

  it("should allow the borrower to authorize another wallet", async function () {
    await repayment.connect(borrower).proposeWallet(
      agreementId,
      secondWallet.address
    );

    await repayment.connect(secondWallet).acceptWallet(
      agreementId
    );

    expect(
      await repayment.getWalletAuthorization(
        agreementId,
        secondWallet.address
      )
    ).to.equal(true);
  });

  it("should allow the borrower to revoke an additional wallet", async function () {
    await repayment.connect(borrower).proposeWallet(
      agreementId,
      secondWallet.address
    );

    await repayment.connect(secondWallet).acceptWallet(
      agreementId
    );

    await repayment.connect(borrower).revokeWallet(
      agreementId,
      secondWallet.address
    );

    expect(
      await repayment.getWalletAuthorization(
        agreementId,
        secondWallet.address
      )
    ).to.equal(false);
  });

  it("should collect the first authorized installment", async function () {
    await advanceToStart();

    const authorizationId = ethers.keccak256(
      ethers.toUtf8Bytes("collection-001")
    );

    const auth = await createSignature({
      authorizationId
    });

    const recipientBefore = await usdc.balanceOf(recipient.address);

    await collect(auth);

    const recipientAfter = await usdc.balanceOf(recipient.address);

    expect(recipientAfter - recipientBefore).to.equal(
      WEEKLY_PAYMENT
    );

    const agreement = await repayment.getAgreement(agreementId);

    expect(agreement.totalPaidOnChain).to.equal(
      WEEKLY_PAYMENT
    );
  });

  it("should reject a reused collection authorization", async function () {
    await advanceToStart();

    const authorizationId = ethers.keccak256(
      ethers.toUtf8Bytes("collection-replay")
    );

    const auth = await createSignature({
      authorizationId
    });

    await collect(auth);

    await expect(
      collect(auth)
    ).to.be.revertedWith("Authorization already used");
  });

  it("should reject collections from unauthorized callers", async function () {
    await advanceToStart();

    const authorizationId = ethers.keccak256(
      ethers.toUtf8Bytes("collection-attacker")
    );

    const auth = await createSignature({
      authorizationId
    });

    await expect(
      repayment.connect(attacker).collectInstallment(
        agreementId,
        borrower.address,
        auth.amount,
        auth.globalBefore,
        auth.globalAfter,
        auth.installment,
        auth.nonce,
        auth.deadline,
        auth.authorizationId,
        auth.signature
      )
    ).to.be.reverted;
  });

  it("should reject an expired authorization", async function () {
    await advanceToStart();

    const authorizationId = ethers.keccak256(
      ethers.toUtf8Bytes("collection-expired")
    );

    const deadline = startTime - 1;

    const auth = await createSignature({
      authorizationId,
      deadline
    });

    await expect(
      collect(auth)
    ).to.be.revertedWith("Authorization expired");
  });

  it("should reject collections after agreement cancellation", async function () {
    await repayment.connect(borrower).cancelAgreement(
      agreementId
    );

    await advanceToStart();

    const authorizationId = ethers.keccak256(
      ethers.toUtf8Bytes("collection-cancelled")
    );

    const auth = await createSignature({
      authorizationId
    });

    await expect(
      collect(auth)
    ).to.be.revertedWith("Agreement inactive");
  });

  it("should reject repayment exceeding the global debt limit", async function () {
    await advanceToStart();

    const amount = WEEKLY_PAYMENT + 1n;

    const authorizationId = ethers.keccak256(
      ethers.toUtf8Bytes("collection-over-limit")
    );

    const auth = await createSignature({
      amount,
      globalBefore: TOTAL_DEBT,
      globalAfter: TOTAL_DEBT + amount,
      authorizationId
    });

    await expect(
      collect(auth)
    ).to.be.revertedWith("Global debt limit exceeded");
  });
});