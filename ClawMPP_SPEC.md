# ClawMPP Specification

*Created: March 18, 2026*

## Overview

ClawMPP integrates the Machine Payments Protocol (MPP) into OpenClaw, enabling agents to pay for any MPP-enabled service automatically. One wallet config, access to 100+ services in the Tempo directory (Anthropic, OpenAI, Dune, Alchemy, etc.) without separate API keys.

**Core Value Proposition:**
> "One wallet. Every AI service. No accounts, no API keys, no subscriptions."

## The Problem

**Today (without ClawMPP):**
1. Go to Anthropic console
2. Add credit card
3. Buy credits
4. Generate API key
5. Add key to config
6. Hope you don't leak it
7. Repeat for OpenAI, Google, Dune, Alchemy, etc.

**With ClawMPP:**
1. Fund your agent wallet once
2. Hit any model provider in the directory
3. Pay per call, no accounts anywhere

The wallet becomes the universal API key.

## Use Cases

- Agent running local model (Nemotron, Llama) can call Opus for heavy reasoning tasks without an Anthropic account
- Query Dune Analytics for blockchain data without API key
- Use Alchemy RPC without setting up a project
- Access any of 100+ services in Tempo directory pay-per-use

## Competitive Landscape

### What Exists (x402 focused)

| Project | Protocol | Focus | Gap |
|---------|----------|-------|-----|
| aixyz (AgentlyHQ) | x402 only | Building paid services | No MPP, server-side only |
| Coinbase Payments MCP | x402 only | Wallet access for Claude/Codex | No MPP |
| g402.ai | x402 only | Gateway/proxy | No MPP |

### The Gap

Nobody has built:
- **MPP client in an agent framework** (paying for services)
- **Unified x402 + MPP client** (pay via either protocol)

ClawMPP is first-mover in the MPP client space.

## Why MPP Over x402

1. **Tempo directory** - 100+ services already integrated (Anthropic, OpenAI, Dune, Alchemy, Shopify)
2. **Sessions** - Streaming payments, not per-transaction (better for high-frequency API calls)
3. **Fiat fallback** - Stripe SPT means users can pay with cards, not just crypto
4. **Stripe integration** - Existing Stripe infrastructure, fraud/tax/refunds built-in
5. **Less crowded** - x402 has aixyz, g402, Coinbase. MPP client space is empty.
6. **Enterprise partners** - Anthropic, OpenAI, Visa, Mastercard, DoorDash already on board

## Architecture

```
┌────────────────────────────────────────────────────────┐
│                    OpenClaw Gateway                     │
│                                                        │
│  ┌──────────────────────────────────────────────────┐ │
│  │           Payment Middleware Layer                │ │
│  │                                                  │ │
│  │  ┌─────────────┐  ┌─────────────┐              │ │
│  │  │ MPP Client  │  │ x402 Client │ (Phase 3)    │ │
│  │  │   (mppx)    │  │             │              │ │
│  │  └─────────────┘  └─────────────┘              │ │
│  │         │                                       │ │
│  │  ┌─────────────────────────────────────────┐   │ │
│  │  │         Spending Controls               │   │ │
│  │  │  - Per-call limits                      │   │ │
│  │  │  - Session limits                       │   │ │
│  │  │  - Daily limits                         │   │ │
│  │  │  - Auto-approve threshold               │   │ │
│  │  │  - Approval prompts                     │   │ │
│  │  └─────────────────────────────────────────┘   │ │
│  │         │                                       │ │
│  │  ┌─────────────────────────────────────────┐   │ │
│  │  │         Transaction Logger              │   │ │
│  │  │  - Log to session                       │   │ │
│  │  │  - Spending summary                     │   │ │
│  │  │  - Export/reporting                     │   │ │
│  │  └─────────────────────────────────────────┘   │ │
│  └──────────────────────────────────────────────────┘ │
│                                                        │
│  Wallet Config:                                        │
│  - Tempo address (0x...)                              │
│  - Or Stripe SPT (linked card)                        │
└────────────────────────────────────────────────────────┘
```

## Configuration

### openclaw.yaml

```yaml
payments:
  enabled: true
  
  # Wallet for crypto payments (Tempo)
  tempo:
    address: "0x..."
    # Or use env var
    # address: "${TEMPO_WALLET_ADDRESS}"
    testnet: false
  
  # Or Stripe SPT for fiat (Phase 2)
  # stripe:
  #   spt_source: "..."
  
  # Spending controls
  limits:
    per_call: 1.00        # Max USD per single call
    per_session: 20.00    # Max USD per session
    daily: 100.00         # Max USD per day
  
  # Auto-approve payments under this amount (no prompt)
  auto_approve_under: 0.25
  
  # Services to allow (whitelist) - empty = allow all
  allowed_services: []
  
  # Services to block (blacklist)
  blocked_services: []
```

### CLI Setup

```bash
openclaw config set payments.enabled true
openclaw config set payments.tempo.address 0x...
openclaw config set payments.limits.daily 50
```

## User Experience

### Basic Flow

```
User: Analyze this smart contract using Dune

Agent: [Payment] Dune Analytics query costs $0.02 (auto-approved)
Agent: [Payment] Paid $0.02 via Tempo
Agent: [Executing query...]
Agent: Here's what I found...
```

### Expensive Call (Over Auto-Approve Threshold)

```
User: Run deep analysis with Claude Opus

Agent: This will cost approximately $0.50 for Opus API call. Approve? (y/n)

User: y

Agent: [Payment] Paid $0.50 via Tempo
Agent: [Executing...]
```

### Session Status

```
/status

Session: 2h 34m
Model: nemotron (local)
Payments: $0.87 total
  - Dune Analytics: $0.06 (3 calls)
  - Anthropic Opus: $0.50 (1 call)  
  - Alchemy RPC: $0.31 (47 calls)
```

## Technical Implementation

### Dependencies

- `mppx` - Official MPP TypeScript SDK from Stripe/Tempo

### Core Components

#### 1. PaymentMiddleware

Wraps fetch to intercept HTTP requests:
- Detects 402 responses
- Handles MPP payment flow
- Enforces spending limits
- Routes to appropriate payment method (Tempo/Stripe)

#### 2. WalletManager

- Loads wallet config from openclaw.yaml
- Signs Tempo transactions
- Manages Stripe SPT tokens (Phase 2)
- Handles testnet vs mainnet

#### 3. SpendingController

- Tracks spending per call/session/day
- Enforces configured limits
- Triggers approval prompts when threshold exceeded
- Persists daily totals across sessions

#### 4. TransactionLogger

- Logs every payment to session history
- Aggregates spending by service
- Provides summary for /status
- Exports for external reporting

## Roadmap

### Phase 1: MVP (Weekend Project)

- [ ] Basic payment middleware using `mppx`
- [ ] Tempo wallet config in openclaw.yaml
- [ ] Simple per-call limit enforcement
- [ ] Transaction logging to session
- [ ] `/status` shows spending summary

### Phase 2: Full Controls

- [ ] Per-session and daily limits
- [ ] Auto-approve threshold
- [ ] Approval prompts for expensive calls
- [ ] Stripe SPT support (fiat fallback)
- [ ] Service whitelist/blacklist

### Phase 3: Extended Protocol Support

- [ ] x402 support (unified client for both protocols)
- [ ] Spending dashboard/export
- [ ] Budget alerts (Telegram/Discord notifications)
- [ ] Multi-wallet support (different wallets for different services)

## Tempo Directory Services (Launch Partners)

Services available via MPP at launch:

| Category | Services |
|----------|----------|
| Model Providers | Anthropic, OpenAI |
| Data | Dune Analytics |
| Infrastructure | Alchemy, Parallel Web Systems |
| Compute | Merit Systems |
| Commerce | Shopify, DoorDash |
| Payments | Visa, Mastercard, Ramp, Revolut, Nubank |

100+ total services in directory.

## Differentiation vs Competitors

| Feature | aixyz | ClawMPP |
|---------|-------|---------|
| Protocol | x402 only | MPP (+ x402 Phase 3) |
| Focus | Building paid services | Consuming paid services |
| Framework | Standalone | Integrates into OpenClaw |
| Wallet | x402/Coinbase | Tempo + Stripe SPT |
| Tempo directory | ❌ | ✅ (100+ services) |
| Spending controls | ❌ | ✅ Built-in |
| Fiat support | ❌ | ✅ via Stripe SPT |

## Resources

- [MPP Official Site](https://mpp.dev/)
- [MPP TypeScript SDK (mppx)](https://mpp.dev/sdk/typescript/)
- [Stripe MPP Docs](https://docs.stripe.com/payments/machine/mpp)
- [Tempo Mainnet Blog](https://tempo.xyz/blog/mainnet)
- [Stripe Blog: Machine Payments Protocol](https://stripe.com/blog/machine-payments-protocol)

## Open Questions

1. **Key management** - How to securely store Tempo wallet private key? Env var? Encrypted config?
2. **Session persistence** - How to track daily spending across gateway restarts?
3. **Multi-user** - If gateway serves multiple users, how to separate wallets/limits?
4. **Error handling** - What happens when payment fails mid-task? Retry? Abort?
5. **Refunds** - Does MPP support refunds? How to handle failed service calls after payment?

---

*This spec will be updated as implementation progresses.*
