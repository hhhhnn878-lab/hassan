globalThis.process = globalThis.process ?? { env: {} };
globalThis.process.env = globalThis.process.env ?? {};
globalThis.process.env.PORT = globalThis.process.env.PORT || "8787";

await import("./dist/index.mjs");

export default {
  async fetch(request, env, ctx) {
    globalThis.process.env = {
      ...globalThis.process.env,
      ...env,
      PORT: globalThis.process.env.PORT || "8787",
    };
    return new Response("Worker running", { status: 200 });
  },
};
