import { cp, mkdir, writeFile } from "node:fs/promises";

const apiUrl = new URL(process.env.LINKLINE_API_URL);
const localApi = apiUrl.protocol === "http:" && ["127.0.0.1", "localhost"].includes(apiUrl.hostname);
if ((!localApi && apiUrl.protocol !== "https:") || apiUrl.username || apiUrl.password ||
    apiUrl.pathname !== "/" || apiUrl.search || apiUrl.hash) {
  throw new Error("LINKLINE_API_URL must be an HTTPS origin or a local HTTP origin.");
}

const publish = new URL("./dist/", import.meta.url);
await mkdir(publish, { recursive: true });
await cp(new URL("./index.html", import.meta.url), new URL("index.html", publish));
await cp(new URL("./src/", import.meta.url), new URL("src/", publish), { recursive: true });
await writeFile(new URL("config.js", publish), [
  `export const API_BASE_URL = ${JSON.stringify(apiUrl.origin)};`,
  "export const SHORT_LINK_BASE_URL = API_BASE_URL;",
  "",
].join("\n"));
