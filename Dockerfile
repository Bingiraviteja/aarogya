FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx vite build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA_DIR=/app/data
# ffmpeg: call and room recordings (any phone format) into plain audio for listening, and the brief's playing speed.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY voice-agent ./voice-agent
COPY web/src/voice/scripts.js ./web/src/voice/scripts.js
COPY web/src/links.js ./web/src/links.js
COPY web/src/ui/format.js ./web/src/ui/format.js
COPY web/src/i18n/detect.js web/src/i18n/lines.js ./web/src/i18n/
COPY --from=build /app/web/dist ./web/dist
EXPOSE 8080
CMD ["node", "server/index.js"]
