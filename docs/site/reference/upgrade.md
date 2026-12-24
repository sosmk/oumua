# Upgrade guide

## Language and CLI: 0.9 → 1.0

No source changes are needed. Rebuild bytecode files you distribute (`oumua build`) to get format v2 everywhere.

## Platform server: 0.9 → 1.0

1. **Back up** the database and your `.env`: `npm run backup` (and copy `OUMUA_SECRETS_KEY` somewhere safe if you haven't).
2. Stop the server.
3. Replace the application files with the 1.0.0 release (keep `data/` and `platform/.env`).
4. `npm install && npm run build`
5. Review new settings in `platform/.env.example`: `OUMUA_SANDBOX`, `OUMUA_SANDBOX_IMAGE`, `OUMUA_RELEASES_DIR`, `OUMUA_CONTACT_EMAIL`, `OUMUA_COMMUNITY_*`.
6. For container isolation: `sh scripts/build-runner-image.sh` and set `OUMUA_SANDBOX=container`.
7. Start the server. Migration 10 runs automatically. Check `/api/health` and Admin → System.

## Rolling back

Stop the server, restore the previous release files and the database backup taken in step 1, and start it again. The 1.0 migration only adds a table, so a 0.9 server also runs against a 1.0 database if you can't restore the backup.

## Studio Desktop

Install the new version over the old one. Settings, the connection and your projects folder are kept.
