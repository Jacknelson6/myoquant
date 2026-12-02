// Local artifact preview, with the same extensionless routes as the deploy host.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname } from "node:path";
const root = resolve("out");
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ico": "image/x-icon", ".jpg": "image/jpeg" };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  let file = resolve(root, `.${path === "/" ? "/index.html" : path}`);
  if (!file.startsWith(`${root}/`)) { res.writeHead(403); res.end(); return; }
  try {
    try { if ((await stat(file)).isDirectory()) file += ".html"; } catch { if (!extname(file)) file += ".html"; }
    const bytes = await readFile(file);
    res.setHeader("Content-Type", mime[extname(file)] ?? "application/octet-stream");
    res.end(bytes);
  } catch { res.writeHead(404); res.end("Not found"); }
});
server.listen(3129, "127.0.0.1", () => console.log("Myoquant export preview at http://localhost:3129"));
process.on("SIGINT", () => server.close());
process.on("SIGTERM", () => server.close());
