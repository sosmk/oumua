# Alternative runner image for OUMUA_SANDBOX=container, built from the official Node image when registry
# access is available (scripts/build-runner-image.sh builds an equivalent image offline from the local
# Node binary; that one is what the test suite verifies). Container mode runs /usr/local/bin/node as uid
# 10001 with the toolchain mounted read-only at the same host path.
# Build: docker build -f infrastructure/runner.Dockerfile -t oumua-runner:local .
FROM node:22-bookworm-slim
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin runner
USER 10001
WORKDIR /
