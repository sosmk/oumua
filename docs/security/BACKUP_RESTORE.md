# Backup and restore

## What to back up
| Item | Where | How often |
|---|---|---|
| Database | `OUMUA_DB_PATH` (default `data/oumua.db`) | daily (more often for busy servers) |
| Secrets key | `OUMUA_SECRETS_KEY` in `platform/.env` | once, stored separately (password manager or offline) |
| Configuration | `platform/.env` | after each change, stored securely |
| Release files | `OUMUA_RELEASES_DIR` | after each release |

Without `OUMUA_SECRETS_KEY`, Cloud app secrets in a backup can't be decrypted.

## Taking a backup
```sh
npm run backup -- /var/backups/oumua      # online VACUUM INTO + integrity check; keeps the newest 14
```
Schedule it with `infrastructure/cron.example` and copy the folder off the server (encrypted).

## Restoring
1. Stop the service: `sudo systemctl stop oumua`.
2. Move the damaged database aside (keep it for investigation).
3. Copy the chosen backup to `OUMUA_DB_PATH`.
4. Make sure `platform/.env` has the same `OUMUA_SECRETS_KEY` as when the backup was taken.
5. Start the service; migrations run automatically. Check `/api/health` and sign in.

## Testing restores
Once a month, restore the latest backup on a separate machine and sign in. A backup you haven't restored is only a hope.
