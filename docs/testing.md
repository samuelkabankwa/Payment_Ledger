# Testing Payment Ledger

## Automated checks

Run these from the project folder before every release.

| What | Command | Covers |
|---|---|---|
| Shared logic | `cd core; npm test` | Calculations, SMS reading, payer matching, merging, share files, backups, reminders |
| Whole app flow | `cd web; npm test` | Two simulated devices: record, share, import, edit on both, merge, restore a backup, old-server backup, Excel report, viewer limits, damaged files |
| Types and build | `cd web; npm run build` | The app compiles |

Use made-up names and numbers in tests. Never put real records in the repository.

## Phone checks before a release

These need real phones, because they involve Android itself (the share sheet, "Open with", storage). Use made-up records, or a copy of real ones on a phone set aside for testing.

### Install and first run
- [ ] Install the app. The "Set up this device" screen appears once.
- [ ] Give the phone a name and choose Recorder. Reopen the app: the setup does not come back.
- [ ] The top bar is not hidden behind the status bar or notch, and no page scrolls sideways.

### Recording
- [ ] Add a worker, then a payment by pasting a MoMo SMS. The payer is matched.
- [ ] Try the same transaction ID again, in lower case. It is refused.
- [ ] Close the app fully (swipe it away) and reopen it. Everything is still there.

### Sharing between two phones
- [ ] Phone A: Share → Send records. The share sheet opens. Send it by WhatsApp.
- [ ] Phone B: tap the file in WhatsApp → Payment Ledger. The preview shows "From <phone A>", with the right counts.
- [ ] Bring the records in. Phone B's totals match phone A's.
- [ ] Phone B: add a payment and share it back. Phone A brings in exactly that change.
- [ ] Open the same file again. It says "You already have everything in this file".
- [ ] Share → Payment Ledger from the Files app also opens the preview.

### Viewer
- [ ] Settings → Viewer. "View only" shows, and the add, edit and delete buttons are gone.
- [ ] A viewer can still open share files and make Excel reports.
- [ ] Settings → Recorder brings the buttons back.

### Files
- [ ] Export Excel. The report opens in a spreadsheet app and the yellow read-only line shows. Cells cannot be typed into.
- [ ] Backup, then open that backup on another phone with Share → Open a share file or backup.
- [ ] File names show the date but not the phone's name.

### Moving from a test build to a release build
A release build cannot install over a test build, because they are signed with different keys. On each phone:
1. Make a backup or share file, and keep it off the phone.
2. Uninstall the test app. This erases its records.
3. Install the release app and bring the backup in.
