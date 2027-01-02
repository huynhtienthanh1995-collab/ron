FROM node:22-alpine
RUN apk add --no-cache docker-cli docker-cli-compose tar zip unzip git openssh-client openssh-keygen
WORKDIR /app
COPY updater.mjs github.mjs ./
CMD ["node", "updater.mjs"]
