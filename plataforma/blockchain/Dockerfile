FROM node:22-bookworm-slim

WORKDIR /blockchain

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY hardhat.config.js ./
COPY contracts ./contracts
COPY scripts ./scripts
COPY entrypoint.sh ./

RUN sed -i 's/\r$//' entrypoint.sh && chmod +x entrypoint.sh
RUN npx hardhat compile

EXPOSE 8545
ENTRYPOINT ["./entrypoint.sh"]
