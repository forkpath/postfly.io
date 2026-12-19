# Build with pnpm nx run worker:package; Nx emits the runtime manifest and lockfile.
FROM node:24.14.1-alpine

# ffprobe reads media metadata; later stages use ffmpeg for conversion.
# yt-dlp downloads videos for ingest.video (it joins streams with ffmpeg). Sites change often:
# when one stops downloading, raise the version here.
RUN apk add --no-cache libc6-compat ffmpeg python3 py3-pip && \
    pip install --no-cache-dir --break-system-packages yt-dlp==2026.12.12 && \
    corepack enable && corepack prepare pnpm@10.34.5 --activate

WORKDIR /app

ENV NODE_ENV=production

COPY dist/services/worker ./

# Install the standalone Nx runtime graph without workspace-only overrides.
RUN --mount=type=cache,id=postfly-runtime-pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts --store-dir=/pnpm/store

CMD ["node", "main.js"]
