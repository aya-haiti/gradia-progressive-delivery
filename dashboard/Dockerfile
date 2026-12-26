FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Le serveur est un fichier unique : aucune dépendance npm dans l'image finale.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production DASHBOARD_HOST=0.0.0.0 DASHBOARD_PORT=4000
COPY --from=build /app/dist ./dist
USER 1000
EXPOSE 4000
CMD ["node", "dist/server.cjs"]
