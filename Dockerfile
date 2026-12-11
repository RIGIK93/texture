# Texture server: Pi and the tools it works with, plus Texture's server, which the Android app and browsers connect to.
# Deploy it on Coolify (or anywhere Docker runs); see docs/server.md.
FROM node:22-bookworm-slim

# What Pi's tools commonly reach for: git, a compiler toolchain, Python, ripgrep.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git openssh-client curl ripgrep python3 build-essential procps less jq unzip \
 && rm -rf /var/lib/apt/lists/*

ARG PI_VERSION=latest
RUN npm install -g @earendil-works/pi-coding-agent@${PI_VERSION} && npm cache clean --force

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY backend.cjs server.cjs sync.cjs web-files.cjs web.js packages.mjs renderer.js index.html style.css icon.png icon.svg ./

# Everything that should survive a redeploy lives in the home folder: projects, Pi's settings, keys and chats,
# and the server's access key. Mount a persistent volume at /home/node.
USER node
ENV HOME=/home/node PORT=8787 TEXTURE_PROJECTS=/home/node/projects NODE_ENV=production
WORKDIR /home/node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "/app/server.cjs"]
