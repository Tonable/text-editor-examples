FROM node:lts-alpine

WORKDIR /usr/src/app

COPY . .

RUN npm i -g pnpm

# Build the UI, then keep only what the server needs. One layer, so dev files
# don't end up in the image.
RUN pnpm install --frozen-lockfile \
    && pnpm run build \
    && rm -r ./node_modules ./src index.html vite.config.js eslint.config.js \
    && pnpm install --prod --frozen-lockfile \
    && pnpm store prune

ENV NODE_ENV=production
ENV PORT=80

EXPOSE $PORT
CMD [ "node", "server/server.js" ]
