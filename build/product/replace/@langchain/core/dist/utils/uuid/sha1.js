// Put in place of the file of @langchain/core by the product build (build/product/replace/README.md).
// The original computes SHA-1 in JavaScript; compiled, that was a tenth of the time of an answer of an agent, as LangGraph names
// each task with a version 5 UUID. node:crypto in the compiled program is .NET's SHA-1. It returns the same bytes, as a Uint8Array.
import { createHash } from "node:crypto";

function sha1(bytes) {
	return new Uint8Array(createHash("sha1").update(bytes).digest());
}
export { sha1 as default };
