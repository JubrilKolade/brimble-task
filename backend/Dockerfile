FROM node:20-slim

# Install system deps: git (for cloning), curl (for railpack install), docker CLI
RUN apt-get update && apt-get install -y \
    git \
    curl \
    ca-certificates \
    gnupg \
    lsb-release \
    python3 \
    make \
    g++ \
    --no-install-recommends && rm -rf /var/lib/apt/lists/*

# Install Docker CLI (we mount the host socket, just need the CLI)
RUN curl -fsSL https://download.docker.com/linux/debian/gpg | gpg --dearmor -o /usr/share/keyrings/docker-archive-keyring.gpg && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/docker-archive-keyring.gpg] \
    https://download.docker.com/linux/debian $(lsb_release -cs) stable" \
    > /etc/apt/sources.list.d/docker.list && \
    apt-get update && apt-get install -y docker-ce-cli --no-install-recommends && \
    rm -rf /var/lib/apt/lists/*

# Install Railpack
RUN curl -sSL https://railpack.com/install.sh | sh -s -- --bin-dir /usr/local/bin --yes

WORKDIR /app

COPY package*.json ./
RUN npm install 

COPY . .

# Compile TypeScript
RUN node_modules/typescript/bin/tsc

EXPOSE 3000

CMD ["node", "dist/index.js"]
