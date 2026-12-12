import * as entry from "./dist/index.mjs";

const app = entry.default ?? entry.app ?? null;

export default {
  async fetch(request, env, ctx) {
    if (typeof app === "function") {
      return new Promise((resolve) => {
        const url = new URL(request.url);
        const req = Object.assign(Object.create(null), {
          method: request.method,
          url: url.pathname + url.search,
          headers: Object.fromEntries(request.headers.entries()),
        });
        const chunks = [];
        const res = {
          statusCode: 200,
          headers: {},
          setHeader(k, v) {
            this.headers[k.toLowerCase()] = v;
          },
          getHeader(k) {
            return this.headers[k.toLowerCase()];
          },
          writeHead(code, hdrs) {
            this.statusCode = code;
            if (hdrs) {
              for (const [k, v] of Object.entries(hdrs)) {
                this.headers[k.toLowerCase()] = v;
              }
            }
          },
          write(chunk) {
            if (chunk) chunks.push(Buffer.from(chunk));
          },
          end(chunk) {
            if (chunk) chunks.push(Buffer.from(chunk));
            resolve(
              new Response(Buffer.concat(chunks), {
                status: this.statusCode,
                headers: this.headers,
              })
            );
          },
        };
        app(req, res);
      });
    }
    if (app && typeof app.fetch === "function") {
      return app.fetch(request, env, ctx);
    }
    return new Response("OK", { status: 200 });
  },
};
