import * as z from "zod/v4";
const t = (name, f) => { try { const r = f(); console.log(name, typeof r + ":" + String(r)); } catch (e) { console.log(name, "ERR", e.message.slice(0, 100)); } };
function run() {
  t("num-nullable", () => z.number().nullable().parse(null));
  t("str-nullable", () => z.string().nullable().parse(null));
  t("bool-nullable", () => z.boolean().nullable().parse(null));
  t("num-nullable-safe", () => z.number().nullable().safeParse(null).data);
  t("num-optional", () => z.number().optional().parse(undefined));
  t("str-optional", () => z.string().optional().parse(undefined));
  t("any-nullable", () => z.any().nullable().parse(null));
  t("null-or-num", () => z.union([z.number(), z.null()]).parse(null));
  t("nullable-nullable", () => z.string().nullable().nullable().parse(null));
  t("obj-field", () => z.object({ c: z.number().nullable() }).parse({ c: null }).c);
  t("obj-field-opt", () => z.object({ c: z.number().optional() }).parse({}).c);
  t("transform-then", () => z.number().nullable().transform((v) => v).parse(null));
  t("tr-ident-str", () => z.string().nullable().transform((v) => v).parse(null));
}
run();
