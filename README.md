# Job Books

A simple accounting tool for a small business. Create jobs, enter what you charge, add costs, and see whether each job made money. Finish with a Profit & Loss statement.

## Using it

Open the app link (or `index.html`) in Chrome, Safari or Edge. Nothing to install and no account.

1. **Jobs** — add a job with its price and dates.
2. **Receipts & expenses** — enter gas, materials and so on. Pick a job, choose "Not sure — match by date", or mark it a general expense (spread across the year's jobs). Add receipt photos if you like.
3. **Payroll** — enter what each payroll cost you (you run payroll elsewhere).
4. **Import from Excel** — bring in an existing spreadsheet of jobs, receipts or payroll.
5. **Profit & Loss** — pick a year, then print it or download it as Excel.

## Your data

Everything is stored in **your own browser on your own computer**. It is not uploaded anywhere, and it is not in this repository. That means:

- Use the same browser and computer each time.
- Open **Settings & backup → Download backup** regularly. Photos are included. **Restore from backup** brings everything back (for example on a new computer).
- Clearing your browser's site data erases the books unless you have a backup.

## For developers

`engine.js` holds all the accounting logic (pure functions, money in integer cents). `index.html` is the interface. Run the tests with:

```bash
node --test test/*.test.js
```

The Excel reader (SheetJS 0.18.5) loads from cdnjs. Without internet, CSV import still works.
