# Marg / Vyapar → EduVault stock sync agent

Keeps the pharmacy's public price list, QR page and FSDA stock disclosure in
step with the billing software already running on the counter PC.

Billing stays where it is. Marg and Vyapar remain the sale ledger; EduVault is
the public, compliance-facing mirror. Nothing here creates a bill, and nothing
here deletes stock — a lot that leaves the export is marked **out of stock**.

---

## What the sync actually does

The export is a **closing-stock snapshot**, not a list of additions. So an
import is a reconcile:

| Export says | EduVault does |
| --- | --- |
| Item, qty 40 | Stock becomes exactly 40, even if it was 40 before (no doubling) |
| Item, qty 12 (was 40) | 28 sold elsewhere — stock becomes 12 |
| Item missing from the export | Marked out of stock, still listed on the price list |
| New MRP / GST | Price list refreshes |
| Same file uploaded again | Skipped by sha256 unless **force** is ticked |

That is why the agent can upload the same file every minute and the counter
never sees phantom stock.

---

## 1. One-time setup on the counter PC

1. **Generate a sync key** — Dashboard → *Stock Sync* → *Generate key* → **Copy**.
   It is shown once; only its hash is stored on the server.
2. Copy this whole `pharmacy-sync` folder to the counter PC, e.g. `C:\EduVault\pharmacy-sync`.
3. Copy `agent.example.json` to `agent.json` and edit it:

   ```json
   {
     "api_base": "https://app.eduvault.in",
     "sync_key": "pk_...paste the key...",
     "watch_dir": "C:\\Marg\\Export",
     "pattern": ["*.csv", "*.xlsx"],
     "source": "marg",
     "interval_seconds": 60
   }
   ```

   Local server instead of the cloud? `"api_base": "http://127.0.0.1:8020"`.
4. Test it by hand before scheduling it:

   ```bat
   agent.bat --check
   ```

   A green `OK` line means the key, the folder and the server all work.

## 2. Make it run on its own

```powershell
powershell -ExecutionPolicy Bypass -File install-task.ps1
```

Registers a task that starts at every logon. Undo with
`powershell -ExecutionPolicy Bypass -File install-task.ps1 -Remove`.

Log: `sync-agent.log` next to `agent.py`.
Check it with `Get-Content sync-agent.log -Tail 20`.

Python is required (3.8+, no packages). Windows installs it from
<https://www.python.org/downloads/windows/> — tick *Add python.exe to PATH*.

---

## 3. Produce the export (the only manual step)

### Marg ERP
1. `Reports → Stock → Batch-wise Stock` (or *Stock Summary*).
2. Date = today, all companies, all batches.
3. `Export → CSV` (Excel also works) into the folder set as `watch_dir`.

### Vyapar
1. `Reports → Stock Summary`.
2. Columns: *Item Name*, *Stock Quantity*, *Sale Price*, *Tax Rate*.
3. `Export → Excel` into the same folder.

Header names are matched loosely — `Item Name` / `Name`, `Stock Quantity` /
`Closing Stock` / `Qty`, `Sale Price` / `MRP` / `Sale Rate`, `Tax Rate` / `GST`
all parse. Column order does not matter.

### No folder possible? Upload by hand
Dashboard → *Stock Sync* → *Upload an export*. Same parser, same reconcile, no
agent needed. Useful for a one-off correction or a PC that cannot run Python.

---

## 4. When something looks wrong

| Symptom | Likely cause |
| --- | --- |
| `401 Unauthorized` | Key was revoked or typed with a stray space |
| `403 Forbidden` | `inventory` module disabled for the store, or not a pharmacy store |
| `429 Too many calls` | Two copies of the agent running — close the extra window |
| `Could not read this file` | Empty export, or the header row is above the data |
| Stock looks doubled | An old build uploaded the file; this release sets, never adds. Upload once more — it fixes itself |
| Price list unchanged | *Auto-publish* is off, or the store has no website yet (Dashboard → *Stock Sync* shows the reason) |

Every run is audited as `pharmacy.sync.imported` (or `…skipped`) with the file
name, row counts and whether a machine key or a person did it.
