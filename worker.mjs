import http from "node:http";

globalThis.process = globalThis.process ?? { env: {} };
globalThis.process.env = globalThis.process.env ?? {};
globalThis.process.env.PORT = globalThis.process.env.PORT || "8787";

let requestListener = null;
const origCreateServer = http.createServer.bind(http);

http.createServer = (optsOrListener, maybeListener) => {
  const listener =
    typeof optsOrListener === "function" ? optsOrListener : maybeListener;
  if (typeof listener === "function") {
    requestListener = listener;
  }
  const server = origCreateServer(optsOrListener, maybeListener);
  server.listen = function () {
    return this;
  };
  return server;
};

await import("./dist/index.mjs");

function withNoIndex(response) {
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    globalThis.process.env = {
      ...globalThis.process.env,
      ...env,
      PORT: globalThis.process.env.PORT || "8787",
    };

    const url = new URL(request.url);

    if (url.pathname === "/robots.txt") {
      return withNoIndex(
        new Response("User-agent: *\nDisallow: /\n", {
          status: 200,
          headers: { "content-type": "text/plain; charset=utf-8" },
        })
      );
    }

    if (typeof requestListener !== "function") {
      return withNoIndex(
        new Response("Express request listener not captured", { status: 500 })
      );
    }

    const bodyBuffer = ["GET", "HEAD"].includes(request.method)
      ? Buffer.alloc(0)
      : Buffer.from(await request.arrayBuffer());

    return withNoIndex(
      await new Promise((resolve, reject) => {
        let index = 0;
        const req = Object.assign(Object.create(null), {
          method: request.method,
          url: url.pathname + url.search,
          headers: Object.fromEntries(request.headers.entries()),
          readable: true,
          read(size) {
            if (index >= bodyBuffer.length) return null;
            const end = size ? Math.min(index + size, bodyBuffer.length) : bodyBuffer.length;
            const chunk = bodyBuffer.subarray(index, end);
            index = end;
            return chunk;
          },
          on(event, fn) {
            if (event === "data" && bodyBuffer.length > 0) fn(bodyBuffer);
            if (event === "end") fn();
            if (event === "error") this._onError = fn;
            return this;
          },
          once(event, fn) {
            if (event === "end") fn();
            return this;
          },
          removeListener() {
            return this;
          },
          emit() {
            return false;
          },
        });

        const chunks = [];
        const res = {
          statusCode: 200,
          statusMessage: "OK",
          headers: Object.create(null),
          setHeader(name, value) {
            this.headers[String(name).toLowerCase()] = value;
          },
          getHeader(name) {
            return this.headers[String(name).toLowerCase()];
          },
          removeHeader(name) {
            delete this.headers[String(name).toLowerCase()];
          },
          writeHead(statusCode, statusMessageOrHeaders, maybeHeaders) {
            this.statusCode = statusCode;
            const hdrs =
              typeof statusMessageOrHeaders === "object"
                ? statusMessageOrHeaders
                : maybeHeaders;
            if (hdrs) {
              for (const [k, v] of Object.entries(hdrs)) {
                this.setHeader(k, v);
              }
            }
          },
          write(chunk) {
            if (chunk != null) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            return true;
          },
          end(chunk) {
            if (chunk != null) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            const outHeaders = new Headers();
            for (const [k, v] of Object.entries(this.headers)) {
              if (Array.isArray(v)) {
                for (const item of v) outHeaders.append(k, String(item));
              } else if (v != null) {
                outHeaders.set(k, String(v));
              }
            }
            resolve(
              new Response(Buffer.concat(chunks), {
                status: this.statusCode,
                headers: outHeaders,
              })
            );
          },
          on() {
            return this;
          },
          once() {
            return this;
          },
          emit() {
            return false;
          },
        };

        try {
          requestListener(req, res);
        } catch (err) {
          reject(err);
        }
      })
    );
  },
};
