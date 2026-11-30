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

  // Reset messages
  const resetMessages = () => {
    setError("");
    setStatus("");
  };

  // Transfer SOL
  const transferSOL = async (
    sender,
    receiver,
    value
  ) => {

    const lamports = Math.round(
      Number(value) * LAMPORTS_PER_SOL
    );

    if (!Number.isSafeInteger(lamports) || lamports <= 0) {
      throw new Error("Invalid SOL amount");
    }

    const transaction = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: sender,
        toPubkey: receiver,
        lamports
      })
    );

    const latestBlockhash =
      await connection.getLatestBlockhash();

    transaction.recentBlockhash =
      latestBlockhash.blockhash;

    transaction.feePayer = sender;

    // Wallet owner must approve the transaction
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

  // Transfer SPL tokens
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
        "Token mint address or decimals are unavailable"
      );
    }

    const mint = new PublicKey(
      token.contractAddress
    );

    const decimals = Number(token.decimals);

    const multiplier = 10 ** decimals;

    const rawAmount =
      Number(value) * multiplier;

    if (
      !Number.isSafeInteger(rawAmount) ||
      rawAmount <= 0
    ) {
      throw new Error(
        "Invalid token amount or precision"
      );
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

    // Create recipient token account if necessary
    transaction.add(
      createAssociatedTokenAccountIdempotentInstruction(
        sender,
        receiverATA,
        receiver,
        mint
      )
    );

    // Add token transfer instruction
    transaction.add(
      createTransferInstruction(
        senderATA,
        receiverATA,
        sender,
        BigInt(rawAmount)
      )
    );

    const latestBlockhash =
      await connection.getLatestBlockhash();

    transaction.recentBlockhash =
      latestBlockhash.blockhash;

    transaction.feePayer = sender;

    // Wallet owner must approve the transaction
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

        // SOL transfer
        signature = await transferSOL(
          sender,
          receiver,
          amount
        );

      } else {

        // SPL token transfer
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

          </div>

          {/* TRANSACTION PREVIEW */}

          {selectedToken && amount && Number(amount) > 0 && (

            <div style={styles.preview}>

              <strong>Transaction Preview</strong>

              <p>
                Asset: {selectedToken.symbol}
              </p>

              <p>
                Amount: {amount}
              </p>

              <p>
                Recipient:{" "}
                {recipient
                  ? recipient.slice(0, 8) +
                    "..." +
                    recipient.slice(-6)
                  : "Not entered"}
              </p>

            </div>

          )}

          {/* ERROR */}

          {error && (

            <p style={styles.error}>
              {error}
            </p>

          )}

          {/* STATUS */}

          {status && (

            <p style={styles.success}>
              {status}
            </p>

          )}

          {/* TRANSFER BUTTON */}

          <button
            onClick={handleTransfer}
            disabled={loading}
            style={{
              ...styles.button,
              opacity: loading ? 0.6 : 1
            }}
          >

            {loading
              ? "Processing Transaction..."
              : "Review & Send"}

          </button>

        </>

      )}

    </section>

  );

}

const styles = {

  card: {
    background: "#ffffff",
    padding: "22px",
    borderRadius: "14px",
    marginBottom: "18px",
    boxShadow: "0 2px 10px rgba(0,0,0,0.05)"
  },

  description: {
    color: "#6b7280",
    fontSize: "14px",
    lineHeight: "1.5"
  },

  field: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    marginTop: "18px"
  },

  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: "13px",
    border: "1px solid #ddd",
    borderRadius: "8px",
    fontSize: "14px",
    background: "#fff"
  },

  balance: {
    color: "#16a34a",
    fontSize: "12px"
  },

  preview: {
    background: "#f3f4f6",
    padding: "14px",
    borderRadius: "8px",
    marginTop: "18px",
    fontSize: "13px",
    wordBreak: "break-all"
  },

  button: {
    width: "100%",
    padding: "15px",
    marginTop: "22px",
    border: "none",
    borderRadius: "8px",
    background: "#16a34a",
    color: "#fff",
    fontSize: "16px",
    fontWeight: "bold",
    cursor: "pointer"
  },

  error: {
    color: "#dc2626",
    background: "#fef2f2",
    padding: "10px