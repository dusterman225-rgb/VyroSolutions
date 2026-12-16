// =========================================================
// VYRO — APP CONFIGURATION (MAINNET)
// =========================================================
// Two lines need your own values:
//   walletConnectProjectId      (paste your WalletConnect project ID)
//   fee.treasuryEthAddress      (an Ethereum 0x... address you control, for the ETH fee; ETH stays off until you set it)

window.VYRO_CONFIG = Object.freeze({
    appName: "VYRO",

    // VyqilPay merchant service (payment requests, business QR, webhooks). Deploy js/merchant-worker.js as its own Cloudflare Worker, then put its address here.
    merchantUrl: "https://vyqil-merchant.dusterman225.workers.dev",

    // VyqilPay encrypted receipts (workers/vyqil-pay). Payment receipts and requests are sent here and stored with their private details
    // (usernames, wallet addresses, note) encrypted. If this address is empty or the worker is unreachable, the app falls back to the older plain receipts
    // until the database rules switch enforceEnc() is turned on.
    recordsUrl: "https://vyqil-pay.dusterman225.workers.dev",

    network: "solana",
    asset: "USDC",

    solana: Object.freeze({
        // Solana MAINNET (used by WalletConnect).
        chainId: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",

        // Dedicated mainnet endpoint. The key is visible to anyone who views this file, so in the
        // Alchemy dashboard restrict it to your website address (allowed domains).
        rpcUrl: "https://solana-mainnet.g.alchemy.com/v2/alch_X9mveVmXQneC5MXDJXAEi",

        // Circle's native USDC on Solana mainnet.
        usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        usdcDecimals: 6,

        explorerTxUrl: "https://solscan.io/tx/"
    }),

    // VYRO service fee: charged to the SENDER on top of the payment (the recipient gets the full
    // amount). 100 basis points = 1%. Sent to the fee wallet inside the same transaction.
    fee: Object.freeze({
        bps: 100,
        // Fee wallet for USDC and SOL (a Solana address).
        treasuryAddress: "HeGjhmZESYB17wcErsq82GcrAhwKyzQL8SZEqd8D6uQV",
        // <<< PUT YOUR ETHEREUM FEE ADDRESS HERE (0x...). Until it is set, ETH payments are switched off.
        treasuryEthAddress: "0x09488B9AA40e4209feb56d75733671c190c98A5B"
    }),

    // Native ETH (the user's wallet signs through WalletConnect). Needs an Ethereum RPC.
    // Same Alchemy key works once Ethereum Mainnet is enabled for that Alchemy app.
    ethereum: Object.freeze({
        chainId: "eip155:1",
        rpcUrl: "https://eth-mainnet.g.alchemy.com/v2/alch_X9mveVmXQneC5MXDJXAEi",
        explorerTxUrl: "https://etherscan.io/tx/"
    }),

    // Per-coin limits for SOL and ETH (in that coin). USDC uses the limits below.
    coins: Object.freeze({
        SOL: Object.freeze({ min: "0.01", max: "1" }),
        ETH: Object.freeze({ min: "0.001", max: "0.05" })
    }),

    limits: Object.freeze({
        minAmountPerPayment: "1",     // USDC ($1)
        maxAmountPerPayment: "100000000"     // USDC. Start small; raise it once you are comfortable.
    }),

    // <<< PUT YOUR WALLETCONNECT PROJECT ID HERE (between the quotes)
    walletConnectProjectId: "44f320d19361d5829141766a65015080",
    walletConnectMetadata: {
        name: "VYRO",
        description: "Non-custodial crypto transfers by username.",
        url: window.location.origin,
        icons: []
    }
});
