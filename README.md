# Job Books

A simple accounting tool for a small business. Create jobs, enter what you charge, record what clients pay, add costs, and see whether each job made money. Finish with a Profit & Loss and a package for your accountant.

## Using it

Open the app link (or `index.html`) in Chrome, Safari or Edge. Nothing to install and no account.

1. **Jobs** — add a job with its price and dates. Each job shows what has been received, what is still owed, its costs and its profit.
2. **Money received** — record each payment a client makes, and which job it is for.
3. **Receipts & expenses** — enter gas, materials and so on. Pick a job, choose "Not sure — match by date", or mark it a general expense (spread across the year's jobs). Add receipt photos if you like.
4. **Payroll** — enter what each payroll cost you (you run payroll elsewhere).
5. **Import from Excel** — bring in an existing spreadsheet of jobs, receipts, payroll or payments.
6. **Profit & Loss** — pick a year and a basis, then print it or download it as Excel.
   - **Cash basis**: income is the money actually received, on the date received.
   - **By job**: each job's price counts when the job finishes. Good for judging jobs, not for taxes.
7. **For my accountant** — a Schedule C tax worksheet, one-click zip package (Excel workbook plus receipt photos), and the change history.

## For your accountant

The accountant package is a zip containing `job-books.xlsx` (sheets: Tax summary, Profit & Loss, Money received, Expenses, Payroll, Jobs, Change log) and a `receipts/` folder. Each photo's file name starts with its date and amount, and the Expenses and Payroll sheets list the file next to its row.

The tax summary is a **worksheet that follows Schedule C** (sole proprietors and single-member LLCs). It is not a tax return and not tax advice. Each expense category is mapped to a Schedule C line, and you can change any mapping on the same page. Other business types need their categories mapped by an accountant.

The change history records every addition, edit, deletion and import. It is a visible record, not a tamper-proof one.

## Your data

Everything is stored in **your own browser on your own computer**. It is not uploaded anywhere, and it is not in this repository. That means:

- Use the same browser and computer each time.
- Open **Settings & backup → Download backup** regularly. Photos, payments and the change history are included. **Restore from backup** brings everything back (for example on a new computer).
- Clearing your browser's site data erases the books unless you have a backup.

## For developers

`engine.js` holds all the accounting logic (pure functions, money in integer cents). The interface is split into `app.js` (screens and forms), `import.js` (spreadsheet import), `accountant.js` (tax worksheet, package, history), `photos.js` (receipt photo storage) and `boot.js` (events). Run the tests with:

```bash
node --test test/*.test.js
```

Spreadsheet reading (SheetJS 0.18.5) and zip creation (JSZip 3.10.1) load from cdnjs with integrity checks. Without internet, CSV import still works but the accountant package and Excel downloads need those libraries.
