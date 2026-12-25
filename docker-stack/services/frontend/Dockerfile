FROM node:22-alpine
WORKDIR /app
COPY . .
EXPOSE 3000
CMD ["sh", "-c", "if [ -f package.json ]; then npm ci && npm run build && npm start; else echo 'Mount Next.js frontend source here'; sleep infinity; fi"]
