# Texture server: Pi and the tools it works with, plus Texture's server, which the Android app and browsers connect to.
# Deploy it on Coolify (or anywhere Docker runs); see docs/server.md.
ARG UV_VERSION=0.13
FROM ghcr.io/astral-sh/uv:${UV_VERSION} AS uv
FROM node:22-bookworm-slim

# What Pi's tools commonly reach for: git, a compiler toolchain, Python with pip and venv, search and file tools.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git openssh-client curl wget ripgrep fd-find jq sqlite3 file tree \
      zip unzip xz-utils procps less build-essential pkg-config python3 python3-pip python3-venv python3-dev \
 && rm -rf /var/lib/apt/lists/*
# uv runs Python scripts with the packages they need (uv run --with pandas script.py) without root, caching them in the home folder.
COPY --from=uv /uv /uvx /bin/
# Tells Pi, in every project here, what this machine has and how to get more. Pi reads AGENTS.md from the project's
# folder and every folder above it, so this one sits just above the home folder (the volume) and doesn't touch Pi's own settings.
COPY server-agents.md /home/AGENTS.md

ARG PI_VERSION=latest
RUN npm install -g @earendil-works/pi-coding-agent@${PI_VERSION} && npm cache clean --force

WORKDIR /app
COPY package.json package-lock.json ./
# Optional packages are left out: the only one is a 36 MB drawing library PDF.js uses outside a browser.
RUN npm ci --omit=dev --omit=optional --ignore-scripts && npm cache clean --force
COPY backend.cjs queue.cjs branches.cjs schedule.cjs schedule-tool.cjs schedule-times.js scheduled.js files.cjs plugins-store.cjs file-view.js registry.cjs server.cjs sync.cjs pisetup.cjs devices.cjs handoff.cjs hub.cjs web-files.cjs web.js welcome.js packages.mjs login.mjs mcp.mjs icons.js message-queue.js todo-list.js monitors.js branches.js prompt-picker.js plugins.js renderer.js connector-picks.js connectors.js starter-set.js reply-limit.js file-cards.js provider-icons.js index.html style.css icon.png icon.svg ./
COPY pi/visualize.mjs pi/schedule.mjs pi/browser.mjs pi/limit.mjs pi/monitor.mjs pi/buffers.mjs pi/branches.mjs ./pi/

# Everything that should survive a redeploy lives in the home folder: projects, Pi's settings, keys and chats,
# and the server's access key. Mount a persistent volume at /home/node.
USER node
ENV HOME=/home/node PORT=8787 TEXTURE_PROJECTS=/home/node/projects NODE_ENV=production
# pip installs into ~/.local (on the volume) when not in a venv; Debian otherwise refuses any pip install outside one.
ENV PIP_BREAK_SYSTEM_PACKAGES=1 PATH=/home/node/.local/bin:$PATH
WORKDIR /home/node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "/app/server.cjs"]
