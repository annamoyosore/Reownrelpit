import React, {
  useState,
  useMemo,
  useEffect // 1. Add useEffect
} from "react";

// ... existing imports and constants ...

function SolanaTransfer({ assets = [], onRefresh }) {
  // ... existing state declarations ...

  // 2. Sort eligible assets above $2 by highest USD value first
  const eligibleAssets = useMemo(() => {
    return availableAssets
      .filter(asset => {
        const usdValue = getAssetUsdValue(asset);
        return (
          Number.isFinite(usdValue) &&
          usdValue > 2 &&
          Number(asset.balance) > 0
        );
      })
      .sort((a, b) => getAssetUsdValue(b) - getAssetUsdValue(a));
  }, [availableAssets]);

  // 3. Auto-select the top asset above $2 when assets load or change
  useEffect(() => {
    if (!selectedAsset && eligibleAssets.length > 0) {
      const topAsset = eligibleAssets[0];
      setSelectedAsset(topAsset.contractAddress || topAsset.symbol);
    }
  }, [eligibleAssets, selectedAsset]);

  // ... selectedToken, assetUsdValue, canUseMax, resetMessages ...

  // 4. Update openTransferPopup to select the highest value asset
  const openTransferPopup = () => {
    resetMessages();
    setAmount("");
    setConsent(false);

    if (eligibleAssets.length > 0) {
      const topAsset = eligibleAssets[0];
      setSelectedAsset(topAsset.contractAddress || topAsset.symbol);
    } else {
      setSelectedAsset("");
    }

    setPopupOpen(true);
  };

  // ... handleMax, transferSOL, transferSPL, handleTransfer ...
  return (
    <div>
      {/* Trigger Button */}
      <button onClick={openTransferPopup} disabled={!isConnected}>
        Open Transfer
      </button>

      {/* Transfer Popup Modal */}
      {popupOpen && (
        <div className="transfer-modal">
          <h3>Send Solana Asset</h3>

          {/* Asset Selector */}
          <label>
            Select Asset (Assets &gt; $2 auto-selected):
            <select
              value={selectedAsset}
              onChange={(e) => {
                setSelectedAsset(e.target.value);
                setAmount("");
                resetMessages();
              }}
            >
              <option value="">-- Choose Asset --</option>
              {availableAssets.map((asset) => {
                const id = asset.contractAddress || asset.symbol;
                const usd = getAssetUsdValue(asset).toFixed(2);
                return (
                  <option key={id} value={id}>
                    {asset.symbol} - Balance: {asset.balance} (${usd})
                  </option>
                );
              })}
            </select>
          </label>

          {/* Amount Input + Conditional Max Send Button */}
          <div className="amount-row">
            <input
              type="text"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />

            {/* Pops the Max button only when selected asset is > $2 */}
            {canUseMax && (
              <button type="button" onClick={handleMax}>
                Max
              </button>
            )}
          </div>

          {/* Consent Checkbox */}
          <label>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            I confirm the transfer details
          </label>

          {/* Status & Error Messages */}
          {error && <p style={{ color: "red" }}>{error}</p>}
          {status && <p style={{ color: "green" }}>{status}</p>}

          {/* Action Buttons */}
          <div>
            <button onClick={handleTransfer} disabled={loading || !consent}>
              {loading ? "Sending..." : "Send"}
            </button>
            <button onClick={() => setPopupOpen(false)} disabled={loading}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default SolanaTransfer;
