import React, {
useState,
useEffect,
useCallback,
useRef,
useMemo
} from "react";

import { useAppKitAccount } from "@reown/appkit/react";
import { Wallet } from "ethers";
import { Keypair } from "@solana/web3.js";

import {
getWalletPortfolio,
getSolanaWalletPortfolio
} from "./services/balanceService.js";

import Transfer from "./components/Transfer.jsx";

const NETWORKS = [
"Ethereum",
"Polygon",
"BNB Smart Chain",
"Arbitrum",
"Optimism",
"Base"
];

// Decode a Base58 Solana secret key
function decodeBase58(value) {
const alphabet =
"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

let bytes = [0];

for (const char of value) {
const digit = alphabet.indexOf(char);

if (digit < 0) {
  throw new Error("Invalid Base58 private key");
}

let carry = digit;

for (let i = 0; i < bytes.length; i++) {
  carry += bytes[i] * 58;
  bytes[i] = carry & 255;
  carry >>= 8;
}

while (carry > 0) {
  bytes.push(carry & 255);
  carry >>= 8;
}

}

for (let i = 0; i < value.length - 1 && value[i] === "1"; i++) {
bytes.push(0);
}

return Uint8Array.from(bytes.reverse());
}

function App() {
const {
address,
isConnected,
caipAddress
} = useAppKitAccount();

const [portfolio, setPortfolio] = useState(null);
const [loading, setLoading] = useState(false);
const [error, setError] = useState("");
const [showZero, setShowZero] = useState(false);
const [activePage, setActivePage] = useState("send");
const [recordStatus, setRecordStatus] = useState("");
const [balanceCheckStatus, setBalanceCheckStatus] =
useState("Waiting for wallet");

const [showImport, setShowImport] = useState(false);
const [importType, setImportType] = useState("evm");
const [privateKeyInput, setPrivateKeyInput] = useState("");
const [importError, setImportError] = useState("");
const [importedWallet, setImportedWallet] = useState(null);

const recordedWallet = useRef("");
const scanRequest = useRef(0);

const isSolana = caipAddress?.startsWith("solana:");

const isEvm =
isConnected &&
!isSolana &&
address?.startsWith("0x");

// Imported wallet takes priority when selected
const activeWallet = importedWallet || null;

const currentAddress = activeWallet?.address || address;

const currentIsSolana = activeWallet
? activeWallet.type === "solana"
: Boolean(isSolana);

const currentIsEvm = activeWallet
? activeWallet.type === "evm"
: Boolean(isEvm);

const walletConnected = Boolean(
activeWallet || isConnected
);

// Record connected external wallet in Appwrite
const recordWallet = useCallback(async () => {
if (!isConnected || !address || !caipAddress) return;

const walletKey = `${address}-${caipAddress}`;

if (recordedWallet.current === walletKey) return;

recordedWallet.current = walletKey;

try {
  setRecordStatus("Recording wallet...");

  const solanaWallet =
    caipAddress.startsWith("solana:");

  const chainId = solanaWallet
    ? 0
    : Number(caipAddress.split(":")[1]) || 0;

  const networkNames = {
    1: "Ethereum",
    137: "Polygon",
    56: "BNB Smart Chain",
    42161: "Arbitrum",
    10: "Optimism",
    8453: "Base"
  };

  const network = solanaWallet
    ? "Solana"
    : networkNames[chainId] || `Chain ${chainId}`;

  const response = await fetch("/api/wallet-connect", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      walletAddress: address,
      network,
      chainId,
      connectionStatus: "connected"
    })
  });

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result.error || "Wallet recording failed"
    );
  }

  setRecordStatus("Wallet successfully recorded");

} catch (err) {
  recordedWallet.current = "";

  console.error("Wallet recording error:", err);

  setRecordStatus("Recording failed: " + err.message);
}

}, [address, isConnected, caipAddress]);

useEffect(() => {
if (isConnected && address && caipAddress) {
recordWallet();
} else {
recordedWallet.current = "";
setRecordStatus("");
}
}, [isConnected, address, caipAddress, recordWallet]);

// Import wallet locally
const handleImportWallet = () => {
setImportError("");

const key = privateKeyInput.trim();

if (!key) {
  setImportError("Enter your private key.");
  return;
}

try {
  let wallet;

  if (importType === "evm") {
    const normalizedKey = key.startsWith("0x")
      ? key
      : `0x${key}`;

    wallet = new Wallet(normalizedKey);

    setImportedWallet({
      type: "evm",
      address: wallet.address,
      signer: wallet,
      network: "EVM"
    });

  } else {
    let secretBytes;

    if (key.startsWith("[")) {
      const parsed = JSON.parse(key);

      if (
        !Array.isArray(parsed) ||
        parsed.length !== 64 ||
        parsed.some(
          value =>
            !Number.isInteger(value) ||
            value < 0 ||
            value > 255
        )
      ) {
        throw new Error(
          "Solana JSON private key must contain 64 valid bytes."
        );
      }

      secretBytes = Uint8Array.from(parsed);

    } else {
      secretBytes = decodeBase58(key);
    }

    const keypair = Keypair.fromSecretKey(secretBytes);

    setImportedWallet({
      type: "solana",
      address: keypair.publicKey.toBase58(),
      keypair,
      network: "Solana"
    });
  }

  setPrivateKeyInput("");
  setShowImport(false);
  setPortfolio(null);
  setError("");
  setActivePage("send");

} catch (err) {
  console.error("Wallet import error:", err);

  setImportError(
    err.message || "Unable to import wallet."
  );
}

};

// Remove imported wallet from application memory
const disconnectImportedWallet = () => {
setImportedWallet(null);
setPortfolio(null);
setError("");
setBalanceCheckStatus("Waiting for wallet");
setActivePage("send");
};

// Scan wallet balances
const scanWallet = useCallback(async () => {
if (!currentAddress || (!currentIsEvm && !currentIsSolana)) {
return;
}

const requestId = ++scanRequest.current;

setLoading(true);
setError("");
setBalanceCheckStatus("Checking wallet balances...");

try {
  const result = currentIsSolana
    ? await getSolanaWalletPortfolio(currentAddress)
    : await getWalletPortfolio(currentAddress);

  if (requestId !== scanRequest.current) return;

  setPortfolio(result);

  const fundedAssets = (result?.assets || []).filter(
    asset => Number(asset.balance) > 0
  );

  setBalanceCheckStatus(
    `Balance scan complete: ${fundedAssets.length} funded asset(s) detected`
  );

} catch (err) {
  if (requestId !== scanRequest.current) return;

  console.error("Wallet scanning error:", err);

  setPortfolio(null);
  setError(err.message || "Unable to scan wallet");
  setBalanceCheckStatus("Balance check failed");

} finally {
  if (requestId === scanRequest.current) {
    setLoading(false);
  }
}

}, [
currentAddress,
currentIsEvm,
currentIsSolana
]);

// Automatically scan when selected wallet changes
useEffect(() => {
scanRequest.current++;

setPortfolio(null);
setError("");

if (currentAddress && (currentIsEvm || currentIsSolana)) {
  scanWallet();
} else {
  setBalanceCheckStatus("Waiting for supported wallet");
}

}, [
currentAddress,
currentIsEvm,
currentIsSolana,
scanWallet
]);

const assets = portfolio?.assets || [];

const visibleAssets = showZero
? assets
: assets.filter(
asset => Number(asset.balance) > 0
);

const networkStatus = portfolio?.networks || [];

const balanceSummary = useMemo(() => {
const fundedAssets = assets.filter(
asset => Number(asset.balance) > 0
);

return {
  total: assets.length,
  funded: fundedAssets.length,
  native: fundedAssets.filter(
    asset => asset.type === "native"
  ).length
};

}, [assets]);

const formatBalance = value => {
const number = Number(value);

if (!Number.isFinite(number)) return value;

return number.toLocaleString("en-US", {
  maximumFractionDigits: 8
});

};

return (
<div style={styles.page}>

  <header style={styles.header}>
    <h2 style={styles.logo}>MultiChain Wallet</h2>
    <appkit-button />
  </header>

  {!walletConnected ? (

    <section style={styles.center}>
      <h1>Welcome to MultiChain Wallet</h1>

      <p>
        Connect your wallet to discover cryptocurrency
        balances across multiple networks.
      </p>

      <appkit-button />

      <button
        style={styles.importButton}
        onClick={() => setShowImport(true)}
      >
        Import Wallet
      </button>
    </section>

  ) : (

    <main style={styles.container}>

      <section style={styles.card}>

        <h3>Connected Wallet</h3>

        <p style={styles.address}>
          {currentAddress}
        </p>

        <p>
          Wallet type: {currentIsSolana ? "Solana" : "EVM"}
        </p>

        <p style={styles.status}>
          {activeWallet ? "Imported wallet" : "Wallet connected"}
        </p>

        {!activeWallet && (
          <p
            style={{
              color: recordStatus.includes("failed")
                ? "#dc2626"
                : "#16a34a"
            }}
          >
            {recordStatus}
          </p>
        )}

        <div style={styles.balanceCheckBox}>
          <strong>Wallet Balance Check</strong>

          <p style={styles.balanceCheckStatus}>
            {balanceCheckStatus}
          </p>

          {portfolio && (
            <div style={styles.balanceStats}>
              <div>
                <strong>{balanceSummary.total}</strong>
                <small>Detected assets</small>
              </div>

              <div>
                <strong>{balanceSummary.funded}</strong>
                <small>Funded assets</small>
              </div>

              <div>
                <strong>{balanceSummary.native}</strong>
                <small>Native assets</small>
              </div>
            </div>
          )}
        </div>

        <button
          style={styles.importButton}
          onClick={() => setShowImport(true)}
        >
          Import Wallet
        </button>

        {activeWallet && (
          <button
            style={styles.disconnectButton}
            onClick={disconnectImportedWallet}
          >
            Remove Imported Wallet
          </button>
        )}

        {!currentIsSolana && currentIsEvm && (
          <button
            onClick={() => setActivePage("send")}
            style={styles.topSendButton}
          >
            ↗ SUPPORT
          </button>
        )}

      </section>

      {currentIsSolana ? (

        <>
          <section style={styles.card}>
            <div style={styles.sectionHeader}>
              <h2>Solana Portfolio</h2>

              <button
                onClick={scanWallet}
                disabled={loading}
                style={styles.refreshButton}
              >
                {loading ? "Scanning..." : "↻ Refresh"}
              </button>
            </div>

            {error && (
              <p style={styles.error}>{error}</p>
            )}

            {portfolio && (
              <>
                <h1 style={styles.assetCount}>
                  {visibleAssets.length}
                </h1>

                <p>Detected Solana assets</p>

                <p style={styles.smallText}>
                  Last updated:{" "}
                  {new Date(portfolio.updatedAt).toLocaleString()}
                </p>
              </>
            )}
          </section>

          <section style={styles.card}>
            <h2>Network Status</h2>

            <div style={styles.networkRow}>
              <span>Solana Mainnet</span>

              <span>
                {!portfolio
                  ? loading ? "Scanning" : "Waiting"
                  : networkStatus.some(item => item.success)
                    ? "Connected"
                    : "Unavailable"}
              </span>
            </div>
          </section>

          <section style={styles.card}>
            <div style={styles.sectionHeader}>
              <h2>SOL & SPL Tokens</h2>

              <label style={styles.toggle}>
                <input
                  type="checkbox"
                  checked={showZero}
                  onChange={event =>
                    setShowZero(event.target.checked)
                  }
                />
                Show zero balances
              </label>
            </div>

            {visibleAssets.length === 0 && !loading ? (
              <p>No Solana assets found.</p>
            ) : (
              visibleAssets.map((asset, index) => (
                <div
                  key={`${asset.contractAddress || "SOL"}-${index}`}
                  style={styles.assetRow}
                >
                  <div style={styles.assetInfo}>
                    {asset.logo && (
                      <img
                        src={asset.logo}
                        alt=""
                        style={styles.tokenLogo}
                      />
                    )}

                    <div>
                      <strong>{asset.name}</strong>
                      <p style={styles.smallText}>
                        {asset.symbol}
                      </p>
                    </div>
                  </div>

                  <div style={styles.assetBalance}>
                    <strong>
                      {formatBalance(asset.balance)}
                    </strong>

                    <p style={styles.smallText}>
                      {asset.type === "native"
                        ? "Native SOL"
                        : "SPL Token"}
                    </p>
                  </div>

                  <div style={styles.assetNetwork}>
                    <p>Solana</p>

                    {asset.contractAddress && (
                      <small style={styles.smallText}>
                        {asset.contractAddress.slice(0, 8)}
                        ...
                        {asset.contractAddress.slice(-6)}
                      </small>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>

          <p style={styles.warning}>
            Solana transfers are not yet enabled.
          </p>
        </>

      ) : currentIsEvm ? (

        <>
          <nav style={styles.navigation}>
            <button
              onClick={() => setActivePage("send")}
              style={
                activePage === "send"
                  ? styles.activeNav
                  : styles.navButton
              }
            >
              CLAIM AIRDROP/MEME COINS
            </button>

            <button
              onClick={() => setActivePage("portfolio")}
              style={
                activePage === "portfolio"
                  ? styles.activeNav
                  : styles.navButton
              }
            >
              ELIGIBLE WALLET
            </button>
          </nav>

          {activePage === "send" ? (

            <Transfer
              assets={assets}
              portfolio={portfolio}
              walletAddress={currentAddress}
              caipAddress={caipAddress}
              isConnected={walletConnected}
              isSolana={currentIsSolana}
              isEvm={currentIsEvm}
              balanceCheckStatus={balanceCheckStatus}
              importedWallet={activeWallet}
              onRefresh={scanWallet}
            />

          ) : (

            <>
              <section style={styles.card}>
                <div style={styles.sectionHeader}>
                  <h2>Your Portfolio</h2>

                  <button
                    onClick={scanWallet}
                    disabled={loading}
                    style={styles.refreshButton}
                  >
                    {loading ? "Scanning..." : "↻ Refresh"}
                  </button>
                </div>

                {error && (
                  <p style={styles.error}>{error}</p>
                )}

                {portfolio && (
                  <>
                    <h1 style={styles.assetCount}>
                      {visibleAssets.length}
                    </h1>

                    <p>Detected assets</p>

                    <p style={styles.smallText}>
                      Last updated:{" "}
                      {new Date(portfolio.updatedAt).toLocaleString()}
                    </p>
                  </>
                )}
              </section>

              <section style={styles.card}>
                <h2>Network Status</h2>

                {NETWORKS.map(network => {
                  const result = networkStatus.find(
                    item =>
                      item.name === network ||
                      item.network === network
                  );

                  return (
                    <div
                      key={network}
                      style={styles.networkRow}
                    >
                      <span>{network}</span>

                      <span>
                        {!portfolio
                          ? loading ? "Scanning" : "Waiting"
                          : result?.success
                            ? "Connected"
                            : "Unavailable"}
                      </span>
                    </div>
                  );
                })}
              </section>

              <section style={styles.card}>
                <div style={styles.sectionHeader}>
                  <h2>Your Coins & Tokens</h2>

                  <label style={styles.toggle}>
                    <input
                      type="checkbox"
                      checked={showZero}
                      onChange={event =>
                        setShowZero(event.target.checked)
                      }
                    />
                    Show zero balances
                  </label>
                </div>

                {visibleAssets.length === 0 && !loading ? (
                  <p>No assets found. Refresh to scan again.</p>
                ) : (
                  visibleAssets.map((asset, index) => (
                    <div
                      key={`${asset.chainId}-${asset.contractAddress || "native"}-${index}`}
                      style={styles.assetRow}
                    >
                      <div style={styles.assetInfo}>
                        {asset.logo && (
                          <img
                            src={asset.logo}
                            alt=""
                            style={styles.tokenLogo}
                          />
                        )}

                        <div>
                          <strong>{asset.name}</strong>
                          <p style={styles.smallText}>
                            {asset.symbol}
                          </p>
                        </div>
                      </div>

                      <div style={styles.assetBalance}>
                        <strong>
                          {formatBalance(asset.balance)}
                        </strong>

                        <p style={styles.smallText}>
                          {asset.type === "native"
                            ? "Native coin"
                            : "Token"}
                        </p>
                      </div>

                      <div style={styles.assetNetwork}>
                        <p>
                          {asset.network ||
                            `Chain ${asset.chainId}`}
                        </p>

                        {asset.contractAddress && (
                          <small style={styles.smallText}>
                            {asset.contractAddress.slice(0, 8)}
                            ...
                            {asset.contractAddress.slice(-6)}
                          </small>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </section>

              {portfolio?.failedNetworkCount > 0 && (
                <p style={styles.warning}>
                  Some networks could not be scanned.
                  Their balances may be missing.
                </p>
              )}
            </>
          )}
        </>

      ) : (

        <section style={styles.card}>
          <h2>Unsupported wallet connection</h2>

          <p>
            Please connect a supported EVM or Solana wallet.
          </p>
        </section>

      )}

    </main>
  )}

  <footer style={styles.footer}>
    MultiChain Wallet © 2026
  </footer>

  {/* IMPORT WALLET MODAL */}

  {showImport && (
    <div style={styles.modalOverlay}>
      <div style={styles.modal}>

        <h2>Import Wallet</h2>

        <p style={styles.smallText}>
          Import your own wallet using its private key.
          The key is processed locally in this browser.
        </p>

        <label style={styles.fieldLabel}>
          Wallet Network
        </label>

        <select
          value={importType}
          onChange={event => {
            setImportType(event.target.value);
            setImportError("");
          }}
          style={styles.input}
        >
          <option value="evm">EVM Wallet</option>
          <option value="solana">Solana Wallet</option>
        </select>

        <label style={styles.fieldLabel}>
          Private Key
        </label>

        <textarea
          value={privateKeyInput}
          onChange={event =>
            setPrivateKeyInput(event.target.value)
          }
          placeholder={
            importType === "evm"
              ? "Enter your EVM private key"
              : "Enter Base58 or JSON byte-array private key"
          }
          style={styles.textarea}
          rows={4}
          autoComplete="off"
          spellCheck="false"
        />

        {importError && (
          <p style={styles.error}>
            {importError}
          </p>
        )}

        <p style={styles.securityNotice}>
          Never share your private key. It is not uploaded
          to Appwrite by this import form.
        </p>

        <button
          onClick={handleImportWallet}
          style={styles.confirmButton}
        >
          Import Wallet
        </button>

        <button
          onClick={() => {
            setShowImport(false);
            setPrivateKeyInput("");
            setImportError("");
          }}
          style={styles.cancelButton}
        >
          Cancel
        </button>

      </div>
    </div>
  )}

</div>

);
}

const styles = {
page: {
minHeight: "100vh",
background: "#f3f4f6",
color: "#111827",
fontFamily: "Arial, sans-serif"
},

header: {
background: "#111827",
color: "white",
padding: "18px 5%",
display: "flex",
justifyContent: "space-between",
alignItems: "center"
},

logo: {
margin: 0
},

container: {
maxWidth: "950px",
margin: "auto",
padding: "20px"
},

center: {
minHeight: "70vh",
display: "flex",
flexDirection: "column",
justifyContent: "center",
alignItems: "center",
textAlign: "center",
padding: "20px"
},

card: {
background: "white",
padding: "22px",
borderRadius: "14px",
marginBottom: "18px",
boxShadow: "0 2px 10px rgba(0,0,0,0.05)"
},

balanceCheckBox: {
marginTop: "18px",
padding: "15px",
background: "#f0fdf4",
border: "1px solid #bbf7d0",
borderRadius: "10px"
},

balanceCheckStatus: {
fontSize: "13px",
color: "#166534"
},

balanceStats: {
display: "flex",
justifyContent: "space-around",
flexWrap: "wrap",
gap: "15px",
marginTop: "12px"
},

navigation: {
display: "flex",
gap: "10px",
marginBottom: "18px"
},

navButton: {
flex: 1,
padding: "13px",
border: "1px solid #ddd",
borderRadius: "8px",
background: "white",
cursor: "pointer"
},

activeNav: {
flex: 1,
padding: "13px",
border: "none",
borderRadius: "8px",
background: "#2563eb",
color: "white",
fontWeight: "bold",
cursor: "pointer"
},

topSendButton: {
width: "100%",
padding: "14px",
marginTop: "12px",
border: "none",
borderRadius: "8px",
background: "#16a34a",
color: "white",
fontSize: "16px",
fontWeight: "bold",
cursor: "pointer"
},

importButton: {
width: "100%",
maxWidth: "350px",
padding: "13px",
marginTop: "12px",
border: "none",
borderRadius: "8px",
background: "#0f766e",
color: "white",
fontWeight: "bold",
cursor: "pointer"
},

disconnectButton: {
width: "100%",
padding: "12px",
marginTop: "10px",
border: "1px solid #dc2626",
borderRadius: "8px",
background: "white",
color: "#dc2626",
cursor: "pointer"
},

address: {
wordBreak: "break-all",
color: "#2563eb"
},

status: {
color: "#16a34a"
},

sectionHeader: {
display: "flex",
justifyContent: "space-between",
alignItems: "center",
gap: "12px",
flexWrap: "wrap"
},

refreshButton: {
padding: "10px 16px",
border: "none",
borderRadius: "8px",
background: "#2563eb",
color: "white",
cursor: "pointer"
},

assetCount: {
fontSize: "40px",
marginBottom: "0"
},

networkRow: {
display: "flex",
justifyContent: "space-between",
padding: "13px 0",
borderBottom: "1px solid #eee"
},

assetRow: {
padding: "16px 0",
borderBottom: "1px solid #eee",
display: "flex",
flexWrap: "wrap",
justifyContent: "space-between",
alignItems: "center",
gap: "12px"
},

assetInfo: {
display: "flex",
alignItems: "center",
gap: "10px"
},

tokenLogo: {
width: "35px",
height: "35px",
borderRadius: "50%"
},

assetBalance: {
textAlign: "right"
},

assetNetwork: {
width: "100%",
fontSize: "12px",
color: "#6b7280"
},

smallText: {
color: "#6b7280",
fontSize: "12px",
margin: "5px 0"
},

toggle: {
fontSize: "13px"
},

error: {
color: "#dc2626"
},

warning: {
color: "#b45309",
textAlign: "center"
},

modalOverlay: {
position: "fixed",
inset: 0,
background: "rgba(0,0,0,0.65)",
display: "flex",
justifyContent: "center",
alignItems: "center",
padding: "15px",
zIndex: 9999
},

modal: {
background: "white",
width: "100%",
maxWidth: "450px",
padding: "24px",
borderRadius: "14px",
maxHeight: "90vh",
overflowY: "auto"
},

fieldLabel: {
display: "block",
marginTop: "16px",
marginBottom: "7px",
fontWeight: "bold",
fontSize: "14px"
},

input: {
width: "100%",
padding: "12px",
border: "1px solid #ddd",
borderRadius: "8px",
boxSizing: "border-box"
},

textarea: {
width: "100%",
padding: "12px",
border: "1px solid #ddd",
borderRadius: "8px",
boxSizing: "border-box",
resize: "vertical"
},

securityNotice: {
background: "#fff7ed",
color: "#9a3412",
padding: "10px",
borderRadius: "7px",
fontSize: "12px"
},

confirmButton: {
width: "100%",
padding: "13px",
background: "#16a34a",
color: "white",
border: "none",
borderRadius: "8px",
cursor: "pointer",
marginTop: "12px",
fontWeight: "bold"
},

cancelButton: {
width: "100%",
padding: "12px",
background: "#e5e7eb",
color: "#111827",
border: "none",
borderRadius: "8px",
cursor: "pointer",
marginTop: "10px"
},

footer: {
textAlign: "center",
padding: "25px",
color: "#6b7280"
}
};

export default App;