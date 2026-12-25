// node patch.mjs <node_modules>: small faster parts in files of the npm packages, for the product DLL only (replace/README.md).
// Each must do what the original does. A part that is not found once stops the build: the package changed, so look at the patch again.
import fs from "node:fs";
import path from "node:path";

const patches = [
  {
    // CallbackManager.copy made both metadata objects again for every key, and filtered both lists of tags for every tag.
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `		for (const tag of this.tags) {
			const inheritable = this.inheritableTags.includes(tag);
			manager.addTags([tag], inheritable);
		}
		for (const key of Object.keys(this.metadata)) {
			const inheritable = Object.keys(this.inheritableMetadata).includes(key);
			manager.addMetadata({ [key]: this.metadata[key] }, inheritable);
		}
		for (const handler of additionalHandlers) {
			if (manager.handlers.filter((h) => h.name === "console_callback_handler").some((h) => h.name === handler.name)) continue;
`,
    to: `		for (const tag of this.tags) {
			const inheritable = this.inheritableTags.includes(tag);
			if (manager.tags.includes(tag)) manager.addTags([tag], inheritable);
			else {
				manager.tags.push(tag);
				if (inheritable) manager.inheritableTags.push(tag);
			}
		}
		const metadataKeys = Object.keys(this.metadata);
		if (metadataKeys.length > 0) {
			const inheritableKeys = Object.keys(this.inheritableMetadata);
			for (const key of metadataKeys) {
				const inheritable = inheritableKeys.includes(key);
				if (key === "__proto__") manager.addMetadata({ [key]: this.metadata[key] }, inheritable);
				else {
					const value = this.metadata[key];
					manager.metadata[key] = value;
					if (inheritable) manager.inheritableMetadata[key] = value;
				}
			}
		}
		for (const handler of additionalHandlers) {
			if (manager.handlers.some((h) => h.name === "console_callback_handler" && h.name === handler.name)) continue;
`,
  },
];

for (const { file, from, to } of patches) {
  const full = path.join(process.argv[2], file);
  const parts = fs.readFileSync(full, "utf8").split(from);
  if (parts.length !== 2) throw new Error(`${file}: the part to patch is there ${parts.length - 1} times, not once`);
  fs.writeFileSync(full, parts.join(to));
}
console.log(`[patch] ${patches.length} files`);
