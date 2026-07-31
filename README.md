# Family Finance Tracker

A Node.js tool that auto-reads credit card CSV exports, categorizes transactions, and generates an interactive HTML dashboard.

## How to Use

1. Download CSV exports from your credit card accounts
2. Save them into the `statements/` folder
3. Run:

```bash
node analyze.js
```

4. The report opens in your browser automatically

## Supported Cards

- American Express
- Chase
- Discover
- Citi
- FNBO
- Capital One

Card type is auto-detected from CSV headers.

## Features

- Auto-categorizes transactions (Grocery, Dining, Transportation, Education, etc.)
- Two-level categories: **Needs** vs **Wants** vs **Savings**
- Month-by-month dashboard with charts
- Flags unnecessary spending
- 50/30/20 rule check
- Subscription and dining spending alerts
- Duplicate detection across imports
- Highlights Amazon/Costco/Target transactions that need item-level detail

## Folder Structure

```
Finance/
  ├── statements/     ← drop CSV files here (gitignored)
  ├── receipts/       ← receipt storage (gitignored)
  ├── analyze.js      ← the script
  ├── data.json       ← transaction database (gitignored, auto-generated)
  └── report.html     ← dashboard (gitignored, auto-generated)
```

## Privacy

All financial data (CSVs, transaction database, reports) stays local and is excluded from git via `.gitignore`.
