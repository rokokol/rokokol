import { createServer } from "node:http";
import { resolve } from "node:path";
import sirv from "sirv";

const root = resolve(process.argv[2] ?? "dist");
const prefix = process.env["SITE_BASE"] ?? "/";
const port = Number(process.env["PORT"] ?? "4173");
if (!/^\/(?:[\w.-]+\/)*$/.test(prefix)) throw new Error("SITE_BASE must start and end with /");
const serve = sirv(root, { dev: true, etag: true });
const server = createServer((request, response) => {
  if (!request.url?.startsWith(prefix)) {
    response.writeHead(404).end("Not found");
    return;
  }
  request.url = `/${request.url.slice(prefix.length)}`;
  serve(request, response, () => {
    response.writeHead(404).end("Not found");
  });
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Preview: http://127.0.0.1:${port}${prefix}`);
});
