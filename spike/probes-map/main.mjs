import { renderTemplate } from "@langchain/core/prompts";
async function run() {
  const v = { locations: [{ name: "Tokyo" }, { name: "LA" }], name: "locs" };
  const t = (tpl) => JSON.stringify(renderTemplate(tpl, "mustache", v));
  console.log("1", t("A\n{{#locations}}\n- {{name}}\n{{/locations}}\nend"));
  console.log("3", t("x\n{{#locations}}\n{{/locations}}\ny"));
  console.log("5", t("  {{#locations}}  \nq\n  {{/locations}}  \nr"));
}
run();
