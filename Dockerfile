FROM node:24-alpine

WORKDIR /app
COPY . .
ENV LUMEN_PORT=4196
EXPOSE 4196

CMD ["node", "server.mjs"]
