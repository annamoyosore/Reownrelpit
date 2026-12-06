import React from "react";

export default function DebtAgreement() {
  return (
    <div style={{
      minHeight: "80vh",
      background: "#07111f",
      color: "#fff",
      padding: "35px 22px",
      textAlign: "center"
    }}>
      <h2 style={{ color: "#a78bfa" }}>
        The Story of Blockchain
      </h2>

      <p style={{ lineHeight: 1.9, color: "#cbd5e1" }}>
        Imagine a digital ledger shared by thousands of computers
        around the world. Every confirmed transaction becomes
        part of a record that is difficult to alter.
      </p>

      <p style={{ lineHeight: 1.9, color: "#cbd5e1" }}>
        Blockchain technology allows people to transfer digital
        assets, verify transactions, and interact with smart
        contracts without depending entirely on a central authority.
      </p>

      <p style={{ color: "#a78bfa", marginTop: "25px" }}>
        Welcome to the future of decentralized finance.
      </p>
    </div>
  );
}