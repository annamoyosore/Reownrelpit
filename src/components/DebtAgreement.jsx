import React, { useState } from "react";
import { useAppKit } from "@reown/appkit/react";
import { useAccount, useChainId } from "wagmi";

const RECIPIENT =
  "0x47E11Fd3e3cEF8Ea9beC9805D1F27dBe775B1D69";

const AGREEMENT_AMOUNT = 20000;
const AGREEMENT_WEEKS = 26;
const WEEKLY_AMOUNT = AGREEMENT_AMOUNT / AGREEMENT_WEEKS;

export default function DebtAgreement() {
  const { open } = useAppKit();

  const { address, isConnected } = useAccount();
  const chainId = useChainId();

  const [accepted, setAccepted] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [message, setMessage] = useState("");

  function connectWallet() {
    open();
  }

  function reviewAgreement() {
    if (!isConnected) {
      open();
      return;
    }

    if (!accepted) {
      setMessage(
        "Please review and accept the agreement terms first."
      );
      return;
    }

    setReviewing(true);
    setMessage(
      "Agreement reviewed. Connect this step to your deployed repayment contract authorization."
    );
  }

  return (
    <div style={styles.page}>
      <div style={styles.card}>

        <div style={styles.header}>
          <span style={styles.badge}>
            REPAYMENT AGREEMENT
          </span>

          <h1>Credit Repayment</h1>

          <p style={styles.subtitle}>
            Review your repayment terms before authorizing
            any wallet transaction.
          </p>
        </div>

        <div style={styles.amountBox}>
          <span style={styles.amountLabel}>
            Total Agreement
          </span>

          <h2>$20,000.00</h2>

          <span style={styles.token}>
            USDC · Ethereum
          </span>
        </div>

        <div style={styles.details}>
          <Detail
            label="Agreement duration"
            value="6 months"
          />

          <Detail
            label="Collection interval"
            value="Every 7 days"
          />

          <Detail
            label="Scheduled instalment"
            value={`$${WEEKLY_AMOUNT.toFixed(2)}`}
          />

          <Detail
            label="Number of instalments"
            value="26"
          />

          <Detail
            label="Final instalment"
            value="Adjusted to remaining balance"
          />
        </div>

        <div style={styles.recipientBox}>
          <h3>Payment Recipient</h3>

          <p>
            All authorized repayments are sent to:
          </p>

          <code style={styles.address}>
            {RECIPIENT}
          </code>
        </div>

        <div style={styles.notice}>
          <strong>Important payment information</strong>

          <ul>
            <li>
              Payments are limited by the remaining debt,
              due amount, wallet balance and valid allowance.
            </li>

            <li>
              Partial payments may be collected where
              permitted by the agreement.
            </li>

            <li>
              A scheduler may submit collection transactions
              only under the authorization disclosed to you.
            </li>

            <li>
              Wallet connection does not authorize payment.
              Token approval and payment are separate actions.
            </li>

            <li>
              You can cancel future contract collections.
              ERC-20 token allowance may require a separate
              revocation transaction.
            </li>

            <li>
              Collection attempts may incur network fees.
            </li>
          </ul>
        </div>

        <div style={styles.walletBox}>
          <h3>Wallet Connection</h3>

          {!isConnected ? (
            <button
              style={styles.connectButton}
              onClick={connectWallet}
            >
              Connect Wallet
            </button>
          ) : (
            <>
              <p style={styles.connected}>
                Wallet connected
              </p>

              <code style={styles.address}>
                {address}
              </code>

              <p>
                Chain ID: {chainId}
              </p>
            </>
          )}
        </div>

        <label style={styles.checkboxRow}>
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => {
              setAccepted(e.target.checked);
              setMessage("");
            }}
          />

          <span>
            I have reviewed the total repayment amount,
            schedule, recipient, collection permissions,
            and cancellation terms.
          </span>
        </label>

        <button
          style={{
            ...styles.reviewButton,
            opacity: accepted ? 1 : 0.5
          }}
          disabled={!accepted}
          onClick={reviewAgreement}
        >
          Review Authorization
        </button>

        {reviewing && (
          <div style={styles.reviewBox}>
            <h3>Agreement Review</h3>

            <p>
              You are reviewing authorization for a
              $20,000 USDC repayment agreement.
            </p>

            <p>
              No payment or token approval has been
              submitted by this page.
            </p>

            <p>
              The next step must display the exact
              contract address, allowance cap, token,
              chain and authorization terms before
              requesting a wallet signature.
            </p>
          </div>
        )}

        {message && (
          <p style={styles.message}>
            {message}
          </p>
        )}

        <p style={styles.footer}>
          Please verify all repayment terms independently
          before authorizing any blockchain transaction.
        </p>

      </div>
    </div>
  );
}

function Detail({ label, value }) {
  return (
    <div style={styles.detailRow}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

const styles = {
  page: {
    minHeight: "100vh",
    background: "#070b16",
    padding: "25px 15px",
    color: "#fff",
    fontFamily: "Arial, sans-serif"
  },

  card: {
    maxWidth: 480,
    margin: "auto",
    background: "#111827",
    border: "1px solid #263244",
    borderRadius: 20,
    padding: 24
  },

  header: {
    textAlign: "center",
    marginBottom: 25
  },

  badge: {
    display: "inline-block",
    background: "#312e81",
    color: "#c4b5fd",
    borderRadius: 20,
    padding: "7px 13px",
    fontSize: 11,
    letterSpacing: 1
  },

  subtitle: {
    color: "#9ca3af",
    lineHeight: 1.6
  },

  amountBox: {
    background: "#1e293b",
    borderRadius: 15,
    padding: 22,
    textAlign: "center",
    marginBottom: 20
  },

  amountLabel: {
    color: "#9ca3af",
    fontSize: 13
  },

  token: {
    color: "#a78bfa",
    fontSize: 13
  },

  details: {
    marginBottom: 20
  },

  detailRow: {
    display: "flex",
    justifyContent: "space-between",
    gap: 15,
    padding: "13px 0",
    borderBottom: "1px solid #263244",
    fontSize: 13
  },

  recipientBox: {
    background: "#0b1220",
    padding: 16,
    borderRadius: 12,
    marginBottom: 20
  },

  address: {
    display: "block",
    overflowWrap: "anywhere",
    color: "#a5b4fc",
    fontSize: 12,
    marginTop: 8
  },

  notice: {
    background: "#292116",
    border: "1px solid #854d0e",
    borderRadius: 12,
    padding: 16,
    fontSize: 13,
    lineHeight: 1.7,
    marginBottom: 20
  },

  walletBox: {
    background: "#0b1220",
    padding: 16,
    borderRadius: 12,
    marginBottom: 20
  },

  connected: {
    color: "#86efac"
  },

  connectButton: {
    width: "100%",
    padding: 14,
    border: 0,
    borderRadius: 10,
    background: "#4f46e5",
    color: "#fff",
    fontWeight: "bold"
  },

  checkboxRow: {
    display: "flex",
    alignItems: "flex-start",
    gap: 12,
    fontSize: 13,
    lineHeight: 1.6,
    marginBottom: 20
  },

  reviewButton: {
    width: "100%",
    padding: 16,
    border: 0,
    borderRadius: 12,
    background: "#7c3aed",
    color: "#fff",
    fontWeight: "bold",
    fontSize: 15
  },

  reviewBox: {
    marginTop: 20,
    padding: 16,
    background: "#172554",
    borderRadius: 12,
    fontSize: 13,
    lineHeight: 1.6
  },

  message: {
    marginTop: 15,
    color: "#fbbf24",
    overflowWrap: "anywhere"
  },

  footer: {
    color: "#6b7280",
    fontSize: 11,
    textAlign: "center",
    lineHeight: 1.6,
    marginTop: 22
  }
};