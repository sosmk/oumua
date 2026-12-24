# Deployment hardening guide

1. **Host.** A dedicated Linux VM, automatic security updates, SSH keys only, firewall allowing 22/80/443.
2. **Service user.** Run the platform as an unprivileged user via `infrastructure/systemd/oumua.service` (which also sets `NoNewPrivileges`, `ProtectSystem` and related options). Keep `platform/.env` mode 600.
3. **TLS.** Caddy (`infrastructure/Caddyfile`) obtains certificates automatically. Set `OUMUA_SECURE_COOKIES=1`.
4. **Isolation.** Prefer `OUMUA_SANDBOX=container`:
   ```sh
   sh scripts/build-runner-image.sh          # builds oumua-runner:local from the installed Node
   echo 'OUMUA_SANDBOX=container' >> platform/.env
   ```
   The service user must be allowed to use Docker (membership of the `docker` group is equivalent to root on the host — consider rootless Docker or a dedicated runner VM). Alternatively use `OUMUA_SANDBOX=namespaces` on kernels with unprivileged user namespaces enabled.
5. **Extra layers (recommended).** A seccomp profile for the runner container, gVisor (`--runtime=runsc`) or Firecracker microVMs, and running the runner on a separate host from the database.
6. **Verify.** On the production host run `node --test dist/tests/sandbox.test.js` and check Admin → System → isolation.
7. **Limits.** Keep the defaults for run time, memory and Cloud request size; lower `OUMUA_RUNNER_CONCURRENCY` on small machines.
8. **Monitoring.** External uptime check on `/api/health`, disk alerts, and a weekly review of the security events in Admin → Security.
9. **Backups.** See [BACKUP_RESTORE.md](BACKUP_RESTORE.md).
10. **Keep anonymous execution off** until the sandbox has been reviewed by an independent security professional.
