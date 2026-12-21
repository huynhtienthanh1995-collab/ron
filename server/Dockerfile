FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY *.mjs ./
ENV DATA_DIR=/data PORT=8787
EXPOSE 8787
CMD ["node", "index.mjs"]
