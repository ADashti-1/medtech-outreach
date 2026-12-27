FROM node:20-alpine AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:20-alpine
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build
COPY --from=client-build /app/client/dist /app/client/dist

ENV PORT=3001
EXPOSE 3001
CMD ["npm", "start"]
