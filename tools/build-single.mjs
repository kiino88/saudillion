// شغّل من جذر المستودع لتجميع ملفات الموقع المحلية دون تنزيل Firebase.
import { readFileSync, writeFileSync } from "node:fs";

const read = path => readFileSync(path, "utf8");
const html = read("index.html")
  .replace(/<link rel="stylesheet" href="(css\/[\w.-]+)">/g,
    (_, path) => `<style>\n${read(path)}\n</style>`)
  .replace(/<script( type="module")? src="(js\/[\w.-]+)"><\/script>/g,
    (_, type, path) => `<script${type || ""}>\n${read(path)}\n</script>`);

if (/<script[^>]+src=|<link rel="stylesheet"/.test(html)) {
  throw new Error("بقيت ملفات محلية خارج النسخة المجمّعة");
}
writeFileSync("single-file/krillion-saudi.html", html);
