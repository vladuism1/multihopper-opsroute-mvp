FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3847

USER node
EXPOSE 3847

CMD ["node", "src/server.mjs"]
