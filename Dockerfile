FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /workspace
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json ./
COPY client/package.json ./client/package.json
COPY server/prisma ./server/prisma
RUN DATABASE_URL=postgresql://attendance:build-only@localhost:5432/attendance_erp npm install --include=dev --no-audit --no-fund
COPY . .
RUN DATABASE_URL=postgresql://attendance:build-only@localhost:5432/attendance_erp npm run build
RUN groupadd --system appgroup && useradd --system --gid appgroup --create-home appuser && chown -R appuser:appgroup /workspace
USER appuser
EXPOSE 8000
CMD ["sh", "-c", "npm run db:deploy && if [ \"$APP_ENV\" = development ]; then npm run db:seed; fi && node dist/server.js"]
