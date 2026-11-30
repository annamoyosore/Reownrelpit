import React, { useState, useMemo } from "react";

import {
  useAppKitAccount,
  useAppKitProvider
} from "@reown/appkit/react";

import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  LAMPORTS_PER_SOL
} from "@solana/web3.js";

import {
  getAssociatedTokenAddress,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction
} from "@solana/spl-token";

const connection = new Connection(
  "https://api.mainnet-beta.solana.com",
  "confirmed"
);

// Reserve SOL for network fees when using Max.
const SOL_FEE_RESERVE = 0.01;

// Convert a decimal amount into base units without floating-point rounding.
const toBaseUnits = (value, decimals) => {
  const text = String(value).trim();

  if (!/^\d+(\.\d+)?$/.test(text)) {
    throw new Error("Invalid amount.");
  }

  const [whole, fraction = ""] = text.split(".");

  if (fraction.length > decimals) {
    throw new Error("Amount has too many decimal places.");
  }

  return (
    BigInt(whole) * (10n ** BigInt(decimals)) +
    BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0")
  );
};

const formatBaseUnits = (raw, decimals) => {
  const value = BigInt(raw);
  const divisor = 10n ** BigInt(decimals);

  const whole = value / divisor;
  const remainder = value % divisor;

  if (remainder === 0n) {
    return whole.toString();
  }

  const fraction = remainder
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");

  return `${whole}.${fraction}`;
};

function SolanaTransfer({ assets = [], onRefresh }) {
  const { address, isConnected } = useAppKitAccount();

  const { walletProvider } =
    useAppKitProvider("solana");

  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [selectedAsset, setSelectedAsset] = useState("");

  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);

  // Available Solana assets
  const availableAssets = useMemo(() => {
    return assets.filter(asset =>
      asset.symbol === "SOL" ||
      asset.type === "native" ||
      asset.contractAddress
    );
  }, [assets]);

  const selectedToken = availableAssets.find(
    asset =>
      asset.contractAddress === selectedAsset ||
      asset.symbol === selectedAsset
  );

  // Read the asset's total USD value.
  const assetUsdValue = selectedToken
    ? Number(
        selectedToken.usdValue ??
        selectedToken.valueUsd ??
        (
          Number(selectedToken.priceUsd) *
          Number(selectedToken.balance)
        )
      )
    : 0;

  // Max is available only when the asset value exceeds $2.
  const canUseMax =
    Boolean(selectedToken) &&
    Number.isFinite(assetUsdValue) &&
    assetUsdValue > 2;

  const resetMessages = () => {
    setError("");
    setStatus("");
  };

  // Fill the maximum transferable amount.
  const handleMax = () => {
    resetMessages();
    setConsent(false);

    if (!selectedToken || !canUseMax) {
      setError("Max Send is available only for assets valued above $2.");
      return;
    }

    try {
      const balance = Number(selectedToken.balance);

      if (!Number.isFinite(balance) || balance <= 0) {
        throw new Error("No available balance.");
      }

      const isNative =
        selectedToken.symbol === "SOL" ||
        selectedToken.type === "native";

      if (isNative) {
        // Keep 0.01 SOL aside for network fees.
        const maxAmount = Math.max(
          0,
          balance - SOL_FEE_RESERVE
        );

        if (maxAmount <= 0) {
          throw new Error(
            "Insufficient SOL after reserving network fees."
          );
        }

        setAmount(
          maxAmount.toFixed(9).replace(/\.?0+$/, "")
        );
      } else {
        // SPL token fees are paid in SOL, not in the selected token.
        setAmount(String(selectedToken.balance));
      }

      setStatus("Maximum amount filled. Review before sending.");
    } catch (err) {
      setError(err.message || "Unable to calculate Max Send.");
    }
  };

  // Transfer SOL
  const transferSOL = async (
    sender,
    receiver,
    value
  ) => {
    const lamports = toBaseUnits(value, 9);

    if (lamports <= 0n) {
      throw new Error("Invalid SOL amount.");
    }

    if (lamports > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("SOL amount is too large.");
    }

    const transaction = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: sender,
        toPubkey: receiver,
        lamports: Number(lamports)
      })
    );

    const latestBlockhash =
      await connection.getLatestBlockhash();

    transaction.recentBlockhash =
      latestBlockhash.blockhash;

    transaction.feePayer = sender;

    // User must approve in their connected wallet.
    const signature =
      await walletProvider.sendTransaction(
        transaction,
        connection
      );

    await connection.confirmTransaction(
      {
        signature,
        ...latestBlockhash
      },
      "confirmed"
    );

    return signature;
  };

  // Transfer standard SPL tokens
  const transferSPL = async (
    sender,
    receiver,
    token,
    value
  ) => {
    if (
      !token.contractAddress ||
      !Number.isInteger(Number(token.decimals))
    ) {
      throw new Error(
        "Token mint address or decimals are unavailable."
      );
    }

    const mint = new PublicKey(
      token.contractAddress
    );

    const decimals = Number(token.decimals);
    const rawAmount = toBaseUnits(value, decimals);

    if (rawAmount <= 0n) {
      throw new Error("Invalid token amount.");
    }

    const senderATA =
      await getAssociatedTokenAddress(
        mint,
        sender
      );

    const receiverATA =
      await getAssociatedTokenAddress(
        mint,
        receiver
      );

    const transaction = new Transaction();

    // Create recipient token account if necessary.
    transaction.add(
      createAssociatedTokenAccountIdempotentInstruction(
        sender,
        receiverATA,
        receiver,
        mint
      )
    );

    // Add token transfer instruction.
    transaction.add(
      createTransferInstruction(
        senderATA,
        receiverATA,
        sender,
        rawAmount
      )
    );

    const latestBlockhash =
      await connection.getLatestBlockhash();

    transaction.recentBlockhash =
      latestBlockhash.blockhash;

    transaction.feePayer = sender;

    // User must approve in their connected wallet.
    const signature =
      await walletProvider.sendTransaction(
        transaction,
        connection
      );

    await connection.confirmTransaction(
      {
        signature,
        ...latestBlockhash
      },
      "confirmed"
    );

    return signature;
  };

  // Main transfer handler
  const handleTransfer = async () => {
    resetMessages();

    if (!isConnected || !address) {
      setError("Connect your Solana wallet first.");
      return;
    }

    if (!walletProvider) {
      setError("Solana wallet provider unavailable.");
      return;
    }

    if (!selectedToken) {
      setError("Select an asset.");
      return;
    }

    if (!recipient.trim()) {
      setError("Enter recipient address.");
      return;
    }

    if (!amount || !Number.isFinite(Number(amount))) {
      setError("Enter a valid amount.");
      return;
    }

    if (Number(amount) <= 0) {
      setError("Amount must be greater than zero.");
      return;
    }

    if (Number(amount) > Number(selectedToken.balance)) {
      setError("Insufficient token balance.");
      return;
    }

    if (!consent) {
      setError("Please confirm that you have reviewed this transaction.");
      return;
    }

    setLoading(true);

    try {
      const sender = new PublicKey(address);

      const receiver = new PublicKey(
        recipient.trim()
      );

      if (sender.equals(receiver)) {
        throw new Error(
          "You cannot transfer to your own wallet."
        );
      }

      setStatus("Preparing transaction...");

      let signature;

      const isNative =
        selectedToken.symbol === "SOL" ||
        selectedToken.type === "native";

      if (isNative) {
        signature = await transferSOL(
          sender,
          receiver,
          amount
        );
      } else {
        signature = await transferSPL(
          sender,
          receiver,
          selectedToken,
          amount
        );
      }

      setStatus(
        "Transfer successful! Transaction: " +
        signature
      );

      setRecipient("");
      setAmount("");
      setConsent(false);

      if (onRefresh) {
        await onRefresh();
      }

    } catch (err) {
      console.error(
        "Solana transfer error:",
        err
      );

      setError(
        err.message ||
        "Transaction failed."
      );

    } finally {
      setLoading(false);
    }
  };

  return (
    <section style={styles.card}>

      <h2>Solana Transfer</h2>

      <p style={styles.description}>
        Send SOL and SPL tokens securely using your connected Solana wallet.
      </p>

      {!isConnected ? (

        <p style={styles.error}>
          Connect your Solana wallet to continue.
        </p>

      ) : (

        <>

          {/* WALLET ADDRESS */}

          <div style={styles.field}>
            <label>Connected Wallet</label>

            <input
              value={address || ""}
              readOnly
              style={styles.input}
            />
          </div>

          {/* ASSET SELECTION */}

          <div style={styles.field}>
            <label>Select Asset</label>

            <select
              value={selectedAsset}
              onChange={event => {
                setSelectedAsset(event.target.value);
                setAmount("");
                setConsent(false);
                resetMessages();
              }}
              style={styles.input}
            >
              <option value="">
                Select SOL or SPL Token
              </option>

              {availableAssets.map((asset, index) => {
                const value =
                  asset.contractAddress || asset.symbol;

                return (
                  <option
                    key={`${value}-${index}`}
                    value={value}
                  >
                    {asset.name} ({asset.symbol}) -
                    Balance: {asset.balance}
                  </option>
                );
              })}
            </select>
          </div>

          {/* RECIPIENT */}

          <div style={styles.field}>
            <label>Recipient Address</label>

            <input
              type="text"
              placeholder="Enter Solana wallet address"
              value={recipient}
              onChange={event => {
                setRecipient(event.target.value);
                setConsent(false);
                resetMessages();
              }}
              style={styles.input}
            />
          </div>

          {/* AMOUNT */}

          <div style={styles.field}>
            <label>Amount</label>

            <input
              type="number"
              min="0"
              step="any"
              placeholder="Enter amount"
              value={amount}
              onChange={event => {
                setAmount(event.target.value);
                setConsent(false);
                resetMessages();
              }}
              style={styles.input}
            />

            {selectedToken && (
              <small style={styles.balance}>
                Available: {selectedToken.balance}{" "}
                {selectedToken.symbol}
              </small>
            )}

            {selectedToken && canUseMax && (
              <button
                type="button"
                onClick={handleMax}
                disabled