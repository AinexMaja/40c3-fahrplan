FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev
COPY server.js laden.js ./
ENV NODE_ENV=production PORT=3100 MODEL_DIR=/models
USER node
EXPOSE 3100
CMD ["node", "server.js"]
