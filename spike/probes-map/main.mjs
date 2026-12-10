import { validateSafeUrl, isSameOrigin } from "@langchain/core/utils/ssrf";
function t(n, f) { try { console.log(n, JSON.stringify(f())); } catch (e) { console.log(n, "ERR", String(e && e.message).slice(0, 120)); } }
async function run() {
  t("url-empty-host", () => { const u = new URL("http:///path"); return u.hostname; });
  t("url-bad", () => new URL("not a url").href);
  t("url-bad2", () => new URL("http://").href);
  t("sameOrigin", () => isSameOrigin("not a url", "http://a.com"));
  try { console.log("validate", await validateSafeUrl("http://")); } catch (e) { console.log("validate ERR", String(e && e.message).slice(0, 120)); }
  try { console.log("validate2", await validateSafeUrl("file:///x")); } catch (e) { console.log("validate2 ERR", String(e && e.message).slice(0, 120)); }
}
run();
