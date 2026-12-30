FROM debian:trixie-slim AS compiler
ARG TARGETARCH
ENV PATH=/opt/blood:/usr/lib/llvm-19/bin:$PATH BLOOD_JOBS=2
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl clang-19 lld-19 libc6-dev
RUN set -eu; case "$TARGETARCH" in \
      arm64) arch=arm64; sha=657610f36a2c0b04148a651f2f1308f58ef304e11f2991a4b7e0ad2207db1bce ;; \
      amd64) arch=x86_64; sha=6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b ;; \
      *) exit 1 ;; esac; \
    curl -fsSL --retry 3 "https://github.com/anomalyco/blood/releases/download/v0.0.28/blood-0.0.28-linux-$arch.tar.gz" -o /tmp/blood.tar.gz && \
    echo "$sha  /tmp/blood.tar.gz" | sha256sum -c - && mkdir /opt/blood && tar -xzf /tmp/blood.tar.gz -C /opt/blood
WORKDIR /work/arw
COPY lib.blood jpeg.blood package.blood ./
RUN --network=none blood check && blood test && blood lint && \
    blood build --release --target wasm32-unknown-unknown --emit cdylib -o arw.wasm

FROM compiler AS hash-compiler
WORKDIR /work/hashbench
COPY hash-bench/main.blood hash-bench/package.blood ./
RUN --network=none blood check && blood lint && blood build --release -o /tmp/hashbench

FROM scratch AS checksum-benchmark
COPY --from=hash-compiler /tmp/hashbench /hashbench

FROM scratch AS preview
COPY --from=compiler /work/arw/arw.wasm /arw.wasm
