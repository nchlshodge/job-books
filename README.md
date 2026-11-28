# Job Books

A simple accounting tool for a small business. Create jobs, enter what you charge, record what clients pay, add costs, and see whether each job made money. Finish with a Profit & Loss and a package for your accountant.

## Using it

Open the app link (or `index.html`) in Chrome, Safari or Edge. Nothing to install and no account.

The first time you open it, a short **guide** walks you through adding a job, a payment and a receipt, and shows you the results. Reopen it any time with the **Guide** button. A **Getting started** checklist on the Jobs tab tracks what is left, and **For my accountant** shows plain-language checks before you send anything.

1. **Jobs** — add a job with its price and dates. Each job shows what has been received, what is still owed, its costs and its profit. **Create invoice** makes an invoice for the job.
2. **Money received** — record each payment a client makes, and which job it is for. Type a new row at the top and press Enter.
3. **Receipts & expenses** — type a new row at the top and press Enter. Pick a job, choose "Not sure — match by date", mark it a general expense (spread across the year's jobs), or **split one receipt between jobs**. Job Books remembers what you usually pick for a store or description and fills it in. Add receipt photos by opening an entry. **Set up something that repeats** for regular bills — you are reminded when they are due and asked before anything is added.
4. **Payroll** — enter what each payroll cost you (you run payroll elsewhere). Same quick row and repeating option.
5. **Estimates & invoices** — price a job, print or save it as a PDF, turn an accepted estimate into a job with one click, and bill with an invoice that shows what the client has already paid.
6. **Import** — **From my bank**: choose a bank or card file (.qfx / .ofx / .qbo, or CSV/Excel). Lines already in your books are marked matched, new ones are filled in from your past entries for you to check, and entries the bank does not show are listed for a second look. **From a spreadsheet**: bring in jobs, receipts, payroll or payments in any layout.
7. **Profit & Loss** — pick a year and a basis, then print it or download it as Excel.
   - **Cash basis**: income is the money actually received, on the date received.
   - **By job**: each job's price counts when the job finishes. Good for judging jobs, not for taxes.
8. **Tax planner** — an estimate of federal income tax and self-employment tax for the year, what to set aside, quarterly payment amounts, and a list of things to check (contractors who may need a 1099, big equipment purchases, meals, vehicles). See below.
9. **For my accountant** — a Schedule C tax worksheet, one-click zip package (Excel workbook plus receipt photos), and the change history.

## Tax planner and the tax rules file

The planner is a **planning estimate, not tax advice**. It covers federal tax for a sole proprietor or single-member LLC and leaves out state tax, credits and many special situations.

It does not read the tax code. Rates and limits (brackets, standard deduction, Social Security wage base, the 1099 threshold, mileage rate, payment dates…) live in a rules file, `tax-rules.js`, with the IRS documents they came from listed on the page. The built-in file covers 2025 and 2026 and was last checked 2026-11-28. A few figures came from secondary sources and are marked **Please confirm** in the app.

To update for a new year, open **Tax planner → Update the figures**. Download the current rules to see the format, edit the numbers (or ask an AI assistant to prepare a new file from the IRS inflation-adjustment notice), check them against irs.gov, then upload the file. Uploaded years replace the built-in years of the same number and are checked for missing figures first.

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

The logic is pure functions with money in integer cents: `engine.js` (jobs, costs, profit, imports, export), `engine-banking.js` (bank files, matching, autofill, repeating entries), `engine-docs.js` (estimates and invoices) and `engine-tax.js` (the tax planner). `tax-rules.js` holds the tax figures. The interface is split into `app.js` (screens and forms), `entry.js` (quick rows, autofill, splits), `import.js` and `bank.js` (importing), `recurring.js`, `docs.js`, `planner.js`, `accountant.js` (tax worksheet, package, history), `photos.js` (receipt photo storage), `wizard.js` (guide and checklist) and `boot.js` (events). Run the tests with:

```bash
node --test test/*.test.js
```

Spreadsheet reading (SheetJS 0.18.5) and zip creation (JSZip 3.10.1) load from cdnjs with integrity checks. Without internet, CSV import still works but the accountant package and Excel downloads need those libraries.
