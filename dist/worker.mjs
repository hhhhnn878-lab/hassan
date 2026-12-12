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

    if (url.pathname === "/favicon.ico") {
      return withNoIndex(new Response(null, { status: 204 }));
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
        const fakeSocket = {
          remoteAddress: request.headers.get("cf-connecting-ip") || "127.0.0.1",
          encrypted: url.protocol === "https:",
          destroyed: false,
          writable: true,
          readable: true,
          setTimeout() {},
          setNoDelay() {},
          setKeepAlive() {},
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

        const req = new http.IncomingMessage(null);
        req.method = request.method;
        req.url = url.pathname + url.search;
        req.headers = Object.fromEntries(request.headers.entries());
        req.rawHeaders = [];
        for (const [k, v] of request.headers.entries()) {
          req.rawHeaders.push(k, v);
        }
        req.httpVersion = "1.1";
        req.httpVersionMajor = 1;
        req.httpVersionMinor = 1;
        Object.defineProperty(req, "socket", {
          value: fakeSocket,
          configurable: true,
          enumerable: true,
        });
        Object.defineProperty(req, "connection", {
          value: fakeSocket,
          configurable: true,
          enumerable: true,
        });

        let index = 0;
        req.readable = true;
        req.read = function (size) {
          if (index >= bodyBuffer.length) return null;
          const end = size
            ? Math.min(index + size, bodyBuffer.length)
            : bodyBuffer.length;
          const chunk = bodyBuffer.subarray(index, end);
          index = end;
          return chunk;
        };

        const chunks = [];
        const res = Object.create(http.ServerResponse.prototype);
        res.statusCode = 200;
        res.statusMessage = "OK";
        res.headersSent = false;
        res.finished = false;
        res.writableEnded = false;
        res.socket = fakeSocket;
        res.connection = fakeSocket;
        res._headers = Object.create(null);

        res.setHeader = function (name, value) {
          this._headers[String(name).toLowerCase()] = value;
        };
        res.getHeader = function (name) {
          return this._headers[String(name).toLowerCase()];
        };
        res.hasHeader = function (name) {
          return String(name).toLowerCase() in this._headers;
        };
        res.removeHeader = function (name) {
          delete this._headers[String(name).toLowerCase()];
        };
        res.getHeaders = function () {
          return { ...this._headers };
        };
        res.writeHead = function (statusCode, statusMessageOrHeaders, maybeHeaders) {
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
          this.headersSent = true;
          return this;
        };
        res.write = function (chunk) {
          this.headersSent = true;
          if (chunk != null) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          return true;
        };
        res.end = function (chunk) {
          this.headersSent = true;
          this.finished = true;
          this.writableEnded = true;
          if (chunk != null) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const outHeaders = new Headers();
          for (const [k, v] of Object.entries(this._headers)) {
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
          return this;
        };

        try {
          requestListener(req, res);
          if (bodyBuffer.length > 0) {
            req.emit("data", bodyBuffer);
          }
          req.emit("end");
        } catch (err) {
          reject(err);
        }
      })
    );
  },
};
