const http = require("http");

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end(`
    <!DOCTYPE html>
    <html>
      <head><title>brimble sample app</title></head>
      <body style="font-family:monospace;padding:40px;background:#0a0a0a;color:#00ff88;">
        <h1>▲ hello from brimble</h1>
        <p>Deployed at: ${new Date().toISOString()}</p>
        <p>Host: ${req.headers.host}</p>
        <p>Path: ${req.url}</p>
      </body>
    </html>
  `);
});

server.listen(PORT, () => {
  console.log(\`Sample app listening on port \${PORT}\`);
});
