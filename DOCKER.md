# WashHub POS - Docker Deployment Guide

WashHub POS is packaged with a multi-stage, production-ready `Dockerfile` and `docker-compose.yml`.

---

## Quick Start with Docker Compose (Recommended)

To build and launch the container in the background:

```bash
docker compose up -d --build
```

> **Note:** Because this project builds locally from `./Dockerfile` (rather than pulling a pre-published image from Docker Hub), use `--build` instead of `--pull always`. To also refresh the base `node:22-alpine` image during build, run:
> ```bash
> docker compose build --pull && docker compose up -d
> ```

To view live container logs:
```bash
docker compose logs -f
```

To stop the container cleanly:
```bash
docker compose down
```

---

## Quick Start with Docker CLI

### 1. Build the Docker Image
```bash
docker build -t washhub-pos .
```

### 2. Run the Container
```bash
docker run -d \
  -p 3000:3000 \
  --name washhub-pos \
  --restart unless-stopped \
  washhub-pos
```

Access the POS system in your browser:
**http://localhost:3000**

---

## Environment Variables

You can supply custom environment variables via `-e` or in a `.env` file next to `docker-compose.yml`:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP port for the web server |
| `HOST` | `0.0.0.0` | Host interface to bind to |
| `NODE_ENV` | `production` | Node environment (`production` serves precompiled assets) |
| `SMSGO_API_KEY` | *(test key)* | SMSGo.lk gateway API key for SMS customer notifications |
| `SMSGO_SENDER_MASK` | `WashHub` | Telco-approved SMS sender mask/name |

Example with custom port and credentials:
```bash
docker run -d \
  -p 8080:3000 \
  -e PORT=3000 \
  -e SMSGO_API_KEY="your_live_key" \
  -e SMSGO_SENDER_MASK="WashHub" \
  --name washhub-pos \
  washhub-pos
```

---

## Key Features of this Docker Setup

1. **Multi-Stage Build (`node:22-alpine`)**:
   - Compiles Vite frontend and bundles the Express server (`dist/server.cjs`).
   - Resulting production image is lightweight and free of dev-only build tools.
2. **Built-in Health Checks**:
   - Automatic HTTP probes against `/api/health` every 30 seconds.
   - Container status shows `healthy` in `docker ps`.
3. **Non-Root Security**:
   - Container executes under the least-privileged `node` system user (`USER node`).
4. **Graceful Shutdown**:
   - Runs Node directly as PID 1 with `init: true` and handles `SIGTERM`/`SIGINT` cleanly.
5. **Static & API Unified**:
   - Single port serves both static frontend assets and Express API routes.
