// prompt -> fake model -> output parser. Run by Node and as part of the linked assembly;
// the two outputs must match. A failing step is reported and the rest still run.
import { PromptTemplate, ChatPromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { FakeListChatModel } from "@langchain/core/utils/testing";

async function step(name, run) {
  try {
    console.log(`${name}: ${await run()}`);
  } catch (error) {
    console.log(`${name}: FAILED ${error && error.name}: ${error && error.message}`);
  }
}

const template = () => PromptTemplate.fromTemplate("Tell me about {topic}.");
const chat = () => ChatPromptTemplate.fromMessages([["system", "You are terse."], ["human", "{question}"]]);
const model = () => new FakeListChatModel({ responses: ["Hello there"] });
const chain = () => chat().pipe(model()).pipe(new StringOutputParser());
const input = { question: "hi" };

async function main() {
  await step("format", () => template().format({ topic: ".NET" }));
  await step("messages", async () =>
    (await chat().formatMessages(input)).map(m => `${m.getType()}=${m.content}`).join("; "));
  await step("prompt.invoke", async () => (await template().invoke({ topic: "chains" })).toString());
  await step("model.invoke", async () => (await model().invoke("hi")).content);
  await step("parser.invoke", () => new StringOutputParser().invoke("plain"));
  await step("chain.invoke", () => chain().invoke(input));
  await step("chain.batch", async () => (await chain().batch([input, input])).join("|"));
  await step("chain.stream", async () => {
    const chunks = [];
    for await (const chunk of await chain().stream(input)) chunks.push(chunk);
    return JSON.stringify(chunks);
  });
  console.log("done");
}

main();
