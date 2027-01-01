FROM rust:1-bookworm AS build
WORKDIR /app
COPY engine/Cargo.toml engine/Cargo.lock ./engine/
COPY engine/src ./engine/src
RUN cargo build --release --manifest-path engine/Cargo.toml

FROM debian:bookworm-slim
WORKDIR /app
COPY --from=build /app/engine/target/release/x-growth-os-engine /usr/local/bin/x-growth-os-engine
ENV HOST=0.0.0.0
ENV PORT=8000
EXPOSE 8000
USER 65532:65532
CMD ["x-growth-os-engine", "serve"]
