# TsClr changes

Every compiler change this project uses lives on a branch of [bielu/TsClr](https://github.com/bielu/TsClr).
A pull request to [davidwhitney/TsClr](https://github.com/davidwhitney/TsClr) is opened only after approval.
Upstream `main` was `b9cc2d5` when these branches were made.

`poc/shared-construction` is the branch `build/Dockerfile` pins. It holds all the changes together.

## Not yet sent upstream

Each section has the title and description for its pull request.

### 1. Collect a constructor rest parameter into an array

- **Branch:** `fix/constructor-rest-param` (`fcc85e9`)
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/classes.test.ts`

> The constructor of a module-level class bound a rest parameter to the single argument at its position,
> so using it as an array threw.

### 2. Let nested functions in class bodies see themselves

- **Branch:** `fix/method-nested-self-reference`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/method-nested-functions.test.ts`

> In a method, static method or constructor, a function declaration that referred to its own name
> threw `ReferenceError` or `TypeError`. The step that adds sibling and self references to a declaration's
> captures ran only for function bodies. Constructors also did not hoist declarations or share them through
> the closure environment.
>
> A nested function that also needs a variable from two levels up depends on #6.

### 3. Add `--lower-async`

- **Branch:** `feature/lower-async`, commits `ee2f876`, `fb4f1b4` and `1755e7a`, then `358959d` from `fix/lower-async-operators`
- **Ready:** no. The branch is built on top of the open pull requests below, so it needs rebasing once they are decided
- **Test:** `test/e2e/lower-async.test.ts`
- **Ask first:** it adds optional Babel dependencies, so the maintainer may prefer another design

> `await` blocked its caller instead of suspending it. With `--lower-async`, files containing async or generator
> functions are rewritten into state machines with Babel before compiling. A rewritten file loses its type
> annotations, and syntax such as `?.` and `??` is lowered throughout that file.

### 4. Add a `keepModuleOrder` option

- **Branch:** `feature/lower-async`, commit `1e70d29`
- **Ready:** no. It has no test of its own

> Callers that have already computed the module evaluation order can ask the compiler to keep it instead of
> sorting the modules.

### 5. Run a parent constructor on the subclass instance

- **Branch:** `poc/shared-construction`, commit `5cc7205`
- **Ready:** no. Proof of concept; it changes the runtime and depends on #14
- **Test:** `test/e2e/shared-construction.test.ts`

> `super()` built a separate parent object and copied its properties, so a parent constructor could not see
> overrides and its `this` was not the instance. Methods and accessors now live only on the prototype.

### 6. Quote names that are marshalling or variant keywords

- **Branch:** `fix/il-keyword-names`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/il-keyword-names.test.ts`

> A module variable named `any`, as in `zod`, made `ilasm` fail with a syntax error.

### 7. Give colliding module names distinct classes

- **Branch:** `fix/duplicate-module-names`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/duplicate-module-names.test.ts`

> Module names drop build directories such as `lib` and `dist`, and the extension, so two files could declare
> the same class and `ilasm` failed with duplicate declarations.

### 8. Do not add a second default export to an ES module

- **Branch:** `fix/duplicate-default-export`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/duplicate-default-export.test.ts`

> An ES module that only mentions `module.exports`, as in a bundled CommonJS wrapper, was treated as CommonJS
> and given a `default` export beside its own, which `ilasm` rejected.

### 9. Support function declarations inside try and for-of blocks

- **Branch:** `fix/locals-inside-try`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/functions-inside-try.test.ts`

> A function declared inside a `try`, `catch`, `finally` or `for-of` block failed to compile with `Unknown local`:
> the locals pre-scan read fields that do not exist. Once compiled, such a function could not see its siblings,
> because a declaration inside a block was not shared through the closure environment.

### 10. Compile `import()` and `import.meta` to stand-ins

- **Branch:** `feature/module-loading-stubs`
- **Ready:** applies to upstream `main`
- **Ask first:** it makes unsupported code build and fail when run instead of failing to build
- **Test:** `test/e2e/module-loading-stubs.test.ts`

> `import()` and `import.meta` stopped compilation. `import(x)` now returns a promise that rejects with
> "Dynamic import is not supported by compiled code: x", and `import.meta.url` is a placeholder.

### 11. Link imports to modules of the compilation, and support `export *`

- **Branch:** `feature/link-modules`
- **Ready:** no. It is based on `fix/namespace-import` (#13), so it waits for that
- **Ask first:** it adds a `resolveImport` option to `compile()`
- **Test:** `test/e2e/link-modules.test.ts`

> An import of a package was always left to the runtime, even when the package was compiled into the same
> assembly. `compile()` now takes `resolveImport`, which names the file an import loads. `export * from` and
> `export * as ns from` were ignored without an error; they now re-export. Imports of names the target does
> not export are reported as diagnostics.
>
> This also changes the default: without `resolveImport`, a relative import now binds to the exact file it names
> among the inputs, ahead of the old name matching.

### 12. Export an anonymous default function or class

- **Branch:** `fix/anonymous-default-export`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/modules.test.ts`
- **Conflicts with #7 above (upstream):** both edit the same condition; keep the `node.body` check and the unnamed case
- **Known gap:** the unnamed function or class has the `.name` `$default_export`, where JavaScript gives `default`

> `export default function () {}` and `export default class {}` were not exported, so importing them threw
> `MissingMethodException`.

### 13. Link `require()` to modules of the compilation

- **Branch:** `feature/link-require`
- **Ready:** no. It builds on #11
- **Test:** `test/e2e/link-require.test.ts`

> `require()` of a module compiled into the same assembly was not bound to it. It now runs the module if it has
> not run yet and returns its exports, so a cycle sees the exports set so far.

### 14. Keep the field of a module variable that is shadowed further in

- **Branch:** `fix/exported-captured-variable`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/modules.test.ts`

> A module variable lost its static field when any function captured a parameter or local of the same name, so
> exporting it threw `MissingFieldException`. This is the shape of a compiled TypeScript enum or namespace.

### 15. Add the `BigInt` function

- **Branch:** `fix/bigint-global`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/bigint-global.test.ts`

> `BigInt` was not defined. Adds it with `asIntN` and `asUintN`.

### 16. Translate code point escapes in unicode regular expressions

- **Branch:** `fix/regex-code-point-escape`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/regex-code-point-escape.test.ts`
- **Known gap:** code points above `\u{ffff}` are not translated

> A pattern with `\u{...}` and the `u` flag threw `RegexParseException`.

### 17. Call `super()` as a value when the parent is not a class of the module

- **Branch:** `fix/extends-variable-parent`
- **Ready:** no. It builds on #14 (upstream)
- **Test:** `test/e2e/extends-variable-parent.test.ts`

> A class extending a function held in a variable, as with a required `EventEmitter`, threw
> `MissingMethodException` on `super()`.

### 18. Make `DataView` work over a new `ArrayBuffer`

- **Branch:** `fix/dataview-buffer-bigint`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/dataview-buffer-bigint.test.ts`
- **Ask first:** `getBigInt64` and `getBigUint64` now return a BigInt, as in JavaScript, not a number

> `new DataView(new ArrayBuffer(n))` threw, and `buffer`, `byteLength` and `byteOffset` were not readable.

### 19. Create `arguments` in class constructors

- **Branch:** `fix/constructor-arguments`
- **Ready:** no. It builds on #17 (upstream)
- **Test:** `test/e2e/constructor-arguments.test.ts`

> `arguments` was not defined in a class constructor, and spreading an `arguments` object threw.

### 20. Add `AsyncLocalStorage`

- **Branch:** `feature/async-local-storage`
- **Ready:** applies to upstream `main`
- **Ask first:** it changes how the event loop and promises run callbacks
- **Test:** `test/e2e/async-local-storage.test.ts`; across lowered `await`, on `poc/shared-construction` only

> Adds `AsyncLocalStorage` from `node:async_hooks` with `getStore`, `run`, `exit`, `enterWith` and `disable`.
> Microtasks, timers and promise reactions run with the stores that were current when they were queued or registered.

### 21. Declare a large enough `.maxstack`

- **Branch:** `fix/maxstack-deep-expressions`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/maxstack-deep-expressions.test.ts`

> Every function declared `.maxstack 16`, so a deeply nested expression threw `InvalidProgramException`.

### 22. Let a parameter default read a captured parameter

- **Branch:** `fix/default-reads-captured-param`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/default-reads-captured-param.test.ts`

> `(a, b = a.name) => () => a` read `a` as undefined in the default.

### 23. Let members of a local class see its name

- **Branch:** `fix/local-class-self-reference`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/local-class-self-reference.test.ts`

> In a class declared in a function, or a class expression, methods, getters and static methods saw the class's
> own name as undefined, and static members could not read the function's variables.

### 24. Inherit static members

- **Branch:** `fix/inherit-static-members`
- **Ready:** no. It builds on #14 (upstream) and #17
- **Test:** `test/e2e/inherit-static-members.test.ts`

> A subclass constructor did not have its parent as prototype, so no static member was inherited.

### 25. Give a class expression that extends a default constructor

- **Branch:** `fix/class-expression-default-ctor`
- **Ready:** no. It builds on #24
- **Test:** `test/e2e/class-expression-default-ctor.test.ts`

> `class extends P {}` as an expression never called `P`'s constructor.

### 26. Add Array shift, unshift, findLast and findLastIndex

- **Branch:** `fix/array-shift-unshift`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/array-shift-unshift.test.ts`

> Arrays had no `shift` or `unshift`, which `p-queue` needs, nor `findLast` or `findLastIndex`.

### 27. Let any enclosing function's local shadow a module variable

- **Branch:** `fix/shadow-grandparent-local`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/shadow-grandparent-local.test.ts`

> Only the nearest function's locals counted, and `new` and template literals passed nothing on, so a nested function read the module variable instead.

### 28. Relay captures through every kind of statement and expression

- **Branch:** `fix/relay-captures`
- **Ready:** no. It builds on #27
- **Test:** `test/e2e/relay-captures.test.ts`

> A function nested two levels down lost its variable when it sat inside a property access, `new`, a template literal, a `try` block, a condition and so on.

### 29. Call the local that shadows a module function

- **Branch:** `fix/shadowed-direct-call`
- **Ready:** no. It builds on #4 (upstream)
- **Test:** `test/e2e/shadowed-direct-call.test.ts`

> Calling a parameter or local named like a module function called the module function, with no error. Minified code does this all the time.

### 30. Run a class expression's constructor on the subclass instance

- **Branch:** commit `af24437` on `poc/shared-construction`; `fix/class-expression-shared-construction` points there, with the whole proof of concept
- **Ready:** no. It builds on the shared-construction proof of concept (`5cc7205`), which does not pass its own tests without later changes
- **Test:** `test/e2e/class-expression-shared-construction.test.ts`

> `super()` did that only for class declarations, so a parent written as a class expression saw a different `this`.

### 31. Lower template literals before regenerator

- **Branch:** `fix/lower-async-template-literal`
- **Ready:** no. It builds on `fix/lower-async-operators`, part of `--lower-async` (#3); adds one Babel dependency
- **Test:** `test/e2e/lower-async-template-literal.test.ts`

> Regenerator cannot rewrite a template literal that contains `await` or `yield`, so the whole file failed to lower and was compiled as written, reported only as a diagnostic.

### 32. Find super in every kind of statement and expression

- **Branch:** `fix/super-in-every-node`
- **Ready:** no. It builds on #24
- **Test:** `test/e2e/super-in-every-node.test.ts`

> `super` after `&&` or `||`, in `typeof`, a template literal, spread, a `try` block or a `for...of` iterable was reported as not defined.

### 33. Keep a catch binding in the closure environment when an inner function reads it

- **Branch:** `fix/catch-binding-closure`
- **Ready:** yes, applies to upstream `main`
- **Test:** `test/e2e/catch-binding-closure.test.ts`

> An arrow function or callback created in a `catch` block saw the binding as `undefined`, with no error. It read the closure environment, and the catch handler only stored the exception in a local. A `for...of` variable was already copied across.

### 34. Say which compiled method called something that is not a function

- **Branch:** `fix/not-a-function-name` (items 34 to 39 are commits on this branch; split them before sending upstream)
- **Ready:** yes, applies to the `poc/shared-construction` commit the build pins before it
- **Test:** none; it only adds text to an error that already exists

> `undefined is not a function` and `Cannot read properties of undefined (reading 'x')` named neither the callee nor the caller, and compiled code has no stack with names, so a failure in 700 modules could not be placed. The message now ends with `(called from module.method <- ...)` for the compiled methods that were running. This found items 35 to 39 in a LangGraph run.

### 35. Add `TypedArray.of` and `TypedArray.from`

- **Branch:** `fix/not-a-function-name`
- **Ready:** yes
- **Test:** `test/e2e/typedarray-of-from.test.ts`

> `Uint8Array.of(...)` was undefined. LangChain's uuid code builds its bytes with it (`v1ToV6`, `parse`), and so does every LangGraph run.

### 36. Find closures under unary, update, typeof, spread and instanceof when collecting captures

- **Branch:** `fix/not-a-function-name`
- **Ready:** yes
- **Test:** `test/e2e/closure-capture-operators.test.ts`

> A parameter that only a closure read, where the closure sat under `!`, `-`, `++`, `typeof`, a spread or `instanceof`, was left out of the closure environment, so the closure saw `undefined`. A function expression under `typeof`, spread or `instanceof` was not analysed for its captures at all (`ReferenceError`). Regenerator's output for `if (!(() => cp.v === 1)())` hit it, which is how LangGraph's `candidateNodes` failed.

### 37. Add the legacy `escape` and `unescape` globals

- **Branch:** `fix/not-a-function-name`
- **Ready:** yes
- **Test:** `test/e2e/escape-unescape.test.ts`

> `unescape is not defined`, from a LangGraph dependency.

### 38. Return every match from `String.prototype.match` with the `g` flag

- **Branch:** `fix/not-a-function-name`
- **Ready:** yes
- **Test:** `test/e2e/string-match-global.test.ts`

> `"abcd".match(/../g)` returned one match, the first, as `exec` does, instead of an array of every matching text. LangGraph's `uuid5` splits a hex string with `match(/.{2}/g)` and got one byte.

### 39. Capture the outer variables that a default parameter value reads

- **Branch:** `fix/not-a-function-name`
- **Ready:** yes
- **Test:** `test/e2e/default-param-outer-variable.test.ts`

> The closure analysis looked at the body of a function only, so `function (model, format = self.options.format)` saw `self` as not defined. Regenerator's output for an async method with a default parameter (`_this`) hit it.

### 40. Skip an empty statement when rewriting `super` in a local class

- **Branch:** `fix/not-a-function-name`
- **Ready:** yes
- **Test:** `test/e2e/super-rewriter-empty-body.test.ts`

> A method of a class declared inside a function crashed the compiler with `Cannot read properties of null (reading 'kind')` when it contained a loop or branch with an empty body, such as `while (x);`. The empty statement is lowered to `null`, and the rewriter that finds `super` read its `kind`. `@langchain/langgraph-sdk` has such a loop.

### 41. Walk the top-level statements once in the closure analysis, not once per statement

- **Branch:** `fix/not-a-function-name`
- **Ready:** yes
- **Test:** none of its own: the output is unchanged, so the whole suite and the IL of the 788-module build (same hash before and after) are the check

> `analyzeClosures` called `walkStatementsForFunctions(mod.body, ...)` inside the loop over `mod.body`, so every top-level statement walked the whole module again: quadratic in the size of a module. For the 788 modules of the SDK it made 174 million visits of expressions, instead of 6 million, and was half of the compile time: **36.9 s to 18.8 s** with byte-identical IL. Also adds `TSCLR_TIMING=1`, which prints the time of each phase of a compile, and the option `skipTypeDiagnostics`, which skips the whole-program type check that only produces warnings (the lowering then pays for the queries it needs: 2 s saved of 18.8 s).

### 42. Emit `++` and `--` on an element access

- **Branch:** `fix/not-a-function-name`
- **Ready:** yes
- **Test:** `test/e2e/update-element-access.test.ts`

> `counts[kind]++` compiled to nothing: `emitUpdateOp` handled an identifier and a property access and returned without emitting for any other operand, so the evaluation stack was unbalanced and the runtime refused the method with "Common Language Runtime detected an invalid program". The compiler said nothing, and the product build only checks for `// TODO` comments. The element is now read, changed and written back, with its object and key evaluated once; the old value is the result of the postfix form. The event loop also prints the frames of an `InvalidProgramException`, which name the compiled method. Found by the conformance harness (a test runner's `counts[kind]++`).

### 43. `Promise.all`, `race`, `allSettled` and `any` take any iterable

- **Branch:** `fix/not-a-function-name` (`00cbb7a`)
- **Ready:** yes
- **Test:** `test/e2e/promise-combinators-iterables.test.ts`

> They treated everything but an array as empty: `Promise.race(map.values())` never settled and `Promise.all(map.values())` gave `[]`. LangChain's `RunnableMap` races the values of a `Map`. They now read a Map's `values()`, a Set or a generator through its iterator.

### 44. `lowerAsync`: give each iteration of a loop its own variables

- **Branch:** `fix/not-a-function-name` (`39ad16f`; `package.json` gains `@babel/plugin-transform-block-scoping`)
- **Ready:** yes
- **Tests:** `test/e2e/lower-async-loop-closures.test.ts`, `test/e2e/lower-async-shadowed-loop-variable.test.ts`

> Regenerator hoists every variable of an async or generator function to one scope. A closure made in a loop then saw the last iteration's variables (`fns.push(() => i + j)` gave `23,23,23`), and `for (const buffer of buffers)` in a generator with a parameter `buffer` wrote to the parameter (`atee` gave `[[1,2],[]]`). In `RunnableMap` the first made `Promise.race` return a settled promise for ever, so the thread never reached a timer. The Babel plugin that every normal pipeline runs before regenerator now runs here too. It rewrites `let` and `const` to `var` in every lowered file, so the IL of the whole SDK changes.

### 45. `for (target in object)` with a target that is not a declaration

- **Branch:** `fix/not-a-function-name` (`fa5e07f`)
- **Ready:** yes
- **Test:** `test/e2e/for-in-existing-variable.test.ts`

> The key was never stored: the lowering named the loop variable `<forin>` when the initializer was an expression, so `for (node in grouped) grouped[node]` read `grouped[undefined]`. Block-scoping produces this form from `for (const node in grouped)`, and it broke three agent tests until fixed. A `for-of` with an expression target has the same gap (`<forof>`); the product build never meets it because Babel lowers `for-of` first.

### 46. A local that shares its name with a module function lost the writes closures made to it

- **Branch:** `fix/not-a-function-name` (cf9d133)
- **Ready:** yes
- **Test:** `test/e2e/captured-local-shadows-module-function.test.ts`

> `let d, f = new Promise(e => { d = e })` left `d` undefined when the module also had a function `d`. The emitter read the local instead of the slot the closure wrote to, because it excluded every name that is a module variable or function, not only while the module initialiser runs. In a class constructor or method the closure analysis also did not count the body's own locals as shadowing a module name, so the closure never captured them. web-streams-polyfill's `TransformStream` constructor is written this way, so `new TransformStream()` failed with "undefined is not a function".

### 47. A class expression with a computed member name could not see the local the name is made from

- **Branch:** `fix/not-a-function-name` (3a063a3)
- **Ready:** yes
- **Test:** `test/e2e/class-expression-computed-key-captured.test.ts`

> `var C = class { [k](x) {} }` inside a function failed with "k is not defined". A class expression is lowered to a function that declares the class and returns it, and the closure analysis took the variables its methods use from outside, but not those in a computed member name, so the wrapper never captured `k`. web-streams-polyfill's `polyfill.js` is one function full of such classes (`[ie](e) {...}`), so importing it failed at start-up and took a whole conformance shard (21 files) with it.
### 48. Classes that extend an expression, and classes made by a function that is called more than once

- **Branch:** `fix/not-a-function-name` (cf852e5, after 6de35c1)
- **Ready:** yes
- **Test:** `test/e2e/class-extends-expression.test.ts`

> Three faults behind `class Base extends brand(Error) {}`, the pattern in `@langchain/core`'s `utils/namespace.ts`, where `brand` returns a class that extends its argument:
>
> - A class declaration at module level could extend only a name: `extends mixin(Base)` or `extends ns.Base` failed with "super is not defined". The lowering now evaluates any other expression into a constant before the class.
> - A class made inside a function kept what it extends in a static field, one per class in the source, so each call of the function overwrote the last one's. A class made from another class made by the same function (`mk(mk(P))`) then extended itself and overflowed the stack. The value is now kept in the function's closure environment, one per call; computed field names (`[k] = true`) had the same fault and the same fix.
> - A class expression's wrapper function did not capture the variables its constructor uses from the enclosing function, so `return class extends Base { ctor() { ... tag ... } }` read `tag` as undefined.

### 49. The strings of a tagged template had no `raw`, and an array's elements were not among its own keys

- **Branch:** `fix/not-a-function-name` (5cb9596)
- **Ready:** yes
- **Test:** `test/e2e/tagged-template-raw.test.ts`, `test/e2e/array-own-keys.test.ts`

> - A tag function was given a plain array of the cooked strings, so `strings.raw` was undefined and `String.raw` returned an empty string. It now gets the template object the language describes: the cooked strings with a non-enumerable `raw` array of the strings as written (read from the source, line ends as LF), both frozen. It is not yet one object per tagged template shared between evaluations. `@langchain/core`'s `context` tag read `strings.raw`: 18 conformance tests.
> - `Object.keys`, `Object.values`, `Object.entries` and `Object.getOwnPropertyNames` returned nothing for the elements of an array, and spread or `Object.assign` of an array lost them, because an array keeps its elements apart from its other properties and never added them to the list of own keys. `OwnPropertyKeys` and `OwnPropertyEntries` are now overridable and the array lists its indices, then `length`, then the rest.
> - `Object.freeze` did not freeze the elements of an array, for the same reason: it changes the descriptors it is given, and the elements had none. An array now has a frozen flag that `freeze` sets; its elements and length then report as non-writable and a write to an existing element is refused.

### 50. `super.x` in a getter or setter ran with the parent's prototype as `this`

- **Branch:** `fix/not-a-function-name` (756a5db)
- **Ready:** yes
- **Test:** `test/e2e/super-accessor.test.ts`

> - `super.prop` was rewritten to `$super.prototype.prop`, so a getter there ran with the prototype as `this` (`this.content` undefined: `AIMessage.contentBlocks` failed with `reading 'map'`, 13 conformance tests). A module class's own getters and setters were also not rewritten at all (`super is not defined`). Reads now compile to `Reflect.get(parent, key, this)` and `super.x = v` to `Reflect.set(parent, key, v, this)`, for instance and static members; `Reflect.get` and `Reflect.set` honour their receiver (new `JSObject.GetWithReceiver` / `SetWithReceiver`). Compound assignment to `super.x` is not covered.

### 51. `Function(...)` returned nothing; it now throws an EvalError

- **Branch:** `fix/not-a-function-name` (065a2cf)
- **Ready:** yes
- **Test:** `test/e2e/function-constructor.test.ts`

> - `new Function("a", "return a")` and `Function("...")` returned undefined (or an empty object under `new`), so a library that probes for it believed code generation worked and then failed with "[object Object] is not a function". zod 4 does exactly that (`allowsEval`, then `new Function` in `Doc.compile`): 13 conformance tests. Compiled code cannot compile source text at run time, so the constructor now throws an `EvalError`, as a host that forbids it does (a content security policy); zod then takes its path without generated code. Real support would need the compiler at run time.

### 52. `Object.defineProperty` could not turn an accessor into a data property

- **Branch:** `fix/not-a-function-name` (4b35961)
- **Ready:** yes
- **Test:** `test/e2e/define-property-accessor-to-data.test.ts`

> - Defining a value on a property that had a getter kept the getter and ignored the value. zod 4's lazy properties (`defineLazyInternal`) replace the getter by the computed value this way, so every read after the first returned undefined: `optin` of a schema read as undefined, and parsing an object with a missing optional key failed (`reading 'def'` in `finalizeIssue`, 18 conformance tests). The getter and setter are now dropped, the value is set, `writable` is false unless given, and `enumerable` and `configurable` are kept unless given (§9.1.6.3).

### 53. `Error.prototype` had no writable `name` and `message`, and `toString` only worked on native errors

- **Branch:** `fix/not-a-function-name` (4a47d79)
- **Ready:** yes
- **Test:** `test/e2e/error-subclass-name.test.ts`

> - The error classes exported their C# `Name`, `Message`, `Stack` and `Cause` as getter-only accessors on the prototype, so `SomeError.prototype.name = "X"` failed with "Cannot assign to read only property 'name'" (6 conformance tests: `LangChainError` subclasses). `Error.prototype.name` and `message` are now writable, non-enumerable data properties (`name` is the class's own name on `TypeError.prototype` and the others), as in the language. The instance still gets its own `name`, `message` and `stack`.
> - `Error.prototype.toString` was a C# method on the native instance, so `String(e)` of an error made by a class that extends Error gave undefined. It is now the generic one (§20.5.3.4) that reads `name` and `message` from `this`.

### 54. A thenable that is not a promise was not followed; an error's own name, message and stack were enumerable

- **Branch:** `fix/not-a-function-name` (5ab7ba4)
- **Ready:** yes
- **Test:** `test/e2e/promise-thenable.test.ts`, `test/e2e/error-subclass-name.test.ts`

> - Resolving a promise with an object that has a `then` method did not call it (§27.2.1.3.2), so `await thenable`, `Promise.resolve(thenable)`, `new Promise(r => r(thenable))` and `Promise.all/race/allSettled/any([thenable])` gave the thenable itself. `@langchain/core`'s `ChatModelStream` sub-streams are thenables (`await stream.text`): about 25 conformance tests got the internal `_buffer` instead of the text. A promise now adopts a thenable (its `then` runs in a microtask with once-only resolving functions; a throw rejects; a promise resolved with itself is a TypeError), the `Promise` combinators wrap one, and the native `await` path no longer calls `then` once with one function and takes whatever it returned synchronously.
> - An error's own `name`, `message` and `stack` were enumerable, so `JSON.stringify(error)` and `Object.keys(error)` listed them. They are not now, as in the language; `CopyProperties` (which lets a class that extends Error get them from `super()`) copies an error's non-enumerable ones.

### 55. `new.target` was not defined in a class constructor

- **Branch:** `fix/not-a-function-name` (146e9f0)
- **Ready:** yes
- **Test:** `test/e2e/new-target-class.test.ts`

> - A constructor written as `class` never set up `$newTarget` (only plain functions did), so `new.target` in it, or in an arrow inside it, threw "$newTarget is not defined". The constructor now reads it from `JSFunction.CurrentNewTarget` like a function does, and an arrow that uses it captures it (the analysis had treated `$newTarget` as a module name inside a constructor). Seen in zod 3's `ZodError` (`new.target`-based prototype fix), so a failed validation threw instead of returning the error: 7 conformance tests. Not done: `new.target` of a base constructor reached through `super()` is the base class, not the derived one.

### 56. The assembly text could not be larger than one string; the compiler now hands out its lines

- **Branch:** `fix/not-a-function-name` (50ec4a9)
- **Ready:** yes
- **Test:** none of its own (a size limit; the suite and the conformance run exercise the path)

> - `compile()` returned the assembly as one string, and the SDK's is close to the longest string Node can hold (about 512 MB of characters): after item 55 added a few lines to every class constructor, the largest conformance shard failed with "RangeError: Invalid string length". The result now has `ilLines` (the lines, never joined) and `il` is joined only when read; `writeIl(file, result)` writes the lines in pieces. `build/product/compile.ts` and `spike/load/load.ts` use it, so the product build and the conformance shards no longer have a ceiling on the text. `ilasm` itself has not been tried near a larger file.

### 57. A class expression with a parent initialised its fields before `super()`

- **Branch:** `fix/not-a-function-name` (0c83c54)
- **Ready:** yes
- **Test:** `test/e2e/class-expression-field-order.test.ts`

> - A class written as an expression (`var L = class extends Base { re; }`, which is how the published `@langchain/core` is built) set its own fields first and then ran the constructor body, so `super()` ran after them. A subclass's field of the same name was then overwritten by the parent's: `ListOutputParser` declares `re;`, `NumberedListOutputParser` gives it a regular expression, and the parser ended up with `re` undefined and parsed every list as empty (14 conformance tests). The fields are now set when `super()` returns (module-level classes already did this). The key order of the instance now matches Node's too.

### 58. A .NET class whose constructor throws a JS error crashed the runtime

- **Branch:** `fix/not-a-function-name` (5462c3d)
- **Ready:** yes
- **Test:** `test/e2e/url-constructor-throws.test.ts`

> - `new URL("not a url")` threw a `TypeError` inside the constructor, but the constructor is called by reflection, which wraps what it throws in a `TargetInvocationException`. The script could not catch it (it is not a JS error) and the runtime stopped. The wrapper is now removed when the inner exception is a JS error. Seen in the SSRF tests (`validateSafeUrl("http://")`, `isSameOrigin` with a bad URL).

### 59. JSON.stringify and JSON.parse follow the specification

- **Branch:** `fix/not-a-function-name` (e684607)
- **Ready:** yes
- **Test:** `test/e2e/json-stringify-spec.test.ts`

> - `JSON.stringify` ignored `toJSON`, the replacer (function or list of keys) and the indent argument, wrote a `Date` as `{}` and a `String` object as `{"length":1}`, listed symbol keys, and had no cycle check: a circular object overflowed the stack and stopped the runtime (the four `load()` crash tests). It now follows ES §25.5.2: `toJSON`, replacer, gap, wrapper objects, symbols and functions left out, `TypeError: Converting circular structure to JSON` for a cycle, and a BigInt throws. `JSON.parse` takes a reviver, accepts nesting past 64 levels, and throws a real `SyntaxError`.

### 60. Runaway recursion is a RangeError, not the end of the process

- **Branch:** `fix/not-a-function-name` (fc3075a)
- **Ready:** yes, with one gap (below)
- **Test:** `test/e2e/stack-overflow-range-error.test.ts`

> - A function that calls itself without end overflowed the .NET stack and stopped the process, where Node throws `RangeError: Maximum call stack size exceeded`, which LangChain relies on (`escapeIfNeeded` in `load()` recurses on a circular object and the caller catches the error). `JSFunction` now counts the depth of calls (`JSFunction.MaxCallDepth`, 3000 by default; a host that runs scripts on a thread with a large stack can raise it) and also checks the room left on the stack. The depth is capped well before the stack ends because a catch block runs on top of the frames it caught.
> - **Not covered:** a function with typed number parameters that calls itself is compiled to a direct `$fast` variant that does not go through `JSFunction.Call`, so it still overflows. The check would have to be emitted in that variant's prologue.

### 61. WeakSet did not find the objects it held; WeakMap keyed by a hash code

- **Branch:** `fix/not-a-function-name` (319203b)
- **Ready:** yes
- **Test:** `test/e2e/weakset-identity.test.ts`

> - `WeakSet` stored the hash code of the *boxed* value, which is new on every call, so `has` was false for an object that had been added. `load()`'s cycle check (`pathSet.has(value)`) never fired and the recursion ran until the stack gave out (item 60 turns that into a RangeError; with this fix there is no recursion). `WeakMap` used the identity hash code of the object, which two objects can share (about 26 bits), and held its keys strongly. Both now use `ConditionalWeakTable`, keyed by the object.

### 62. `a?.b?.(x)` called b when it was missing; a replacer function got no capture groups

- **Branch:** `fix/not-a-function-name` (aee432a)
- **Ready:** yes
- **Test:** `test/e2e/optional-call-and-replacer-groups.test.ts`

> - A call whose callee is an optional member and which is itself optional (`iss.inst?._zod.def?.error?.(iss)`, zod's `finalizeIssue`) was lowered as if only the member were optional, so a missing `error` was called: "undefined is not a function". Every zod v4 validation failure went through it. The call now also checks the callee.
> - The function given to `String.prototype.replace` with a regular expression got `(match, offset, string)`; it now gets `(match, ...groups, offset, string)` as in the specification (a group that did not take part is undefined). Seen in `map_keys` (`key.replace(/_+([a-z0-9])/g, (_, c) => c.toUpperCase())`). Named-group objects are not passed yet.

### 63. import("x") of a module that is part of the compilation

- **Branch:** `fix/not-a-function-name` (09fb0b3)
- **Ready:** yes
- **Test:** `test/e2e/dynamic-import-linked.test.ts`

> - `import("./x.js")` with a literal specifier always returned a promise that rejects ("Dynamic import is not supported by compiled code"). When the file is one of the compilation (the linker asks the resolver for kind `"dynamic"`), it now runs the module if it has not run and returns its namespace in a settled promise. A specifier that is computed, or a file that is not in the compilation, keeps the rejection. The namespace is built on each call, so two `import()` of the same module give equal values but not the same object.
> - The build graph (`build/report/graph.mjs`) now follows `import()` edges: the two files that only an `import()` reaches (`js-sha256/hash.js` and `function_calling.js` of `@langchain/core`) are compiled with the rest.

### 64. parseFloat and parseInt read the longest valid prefix

- **Branch:** `fix/not-a-function-name` (efc43a8)
- **Ready:** yes
- **Test:** `test/e2e/parse-float-int-prefix.test.ts`

> - Both took the whole string or gave NaN: `parseFloat("-1e")` was NaN where Node gives -1, `parseFloat("12px")` and `parseInt("12.5px")` were NaN, `parseInt("0x1f")` was NaN, `parseInt("z", 36)` was NaN. They now follow ES §19.2.4 and §19.2.5 (`Number.parseFloat` and `Number.parseInt` are the same functions). Seen in `parsePartialJson` ("-1e").

### 65. Object.entries, Object.values and Object.assign called no accessors

- **Branch:** `fix/not-a-function-name` (efc43a8)
- **Ready:** yes
- **Test:** `test/e2e/object-accessor-values.test.ts`

> - For an own enumerable accessor property these gave undefined (`Object.assign` skipped it): the stored value of an accessor is empty. They now read the property as [[Get]] does. `AIMessageChunk` defines `tool_calls` as own getters, so `mergeMessageRuns` lost the tool calls of a merged AI message. Spread and `JSON.stringify` were already right. `structuredClone` still drops accessors.

### 66. delete on an array element leaves a hole

- **Branch:** `fix/not-a-function-name` (efc43a8)
- **Ready:** yes
- **Test:** `test/e2e/array-delete-holes.test.ts`

> - `delete a[i]` returned true and kept the element. Arrays now track indices with no element (after `delete`, after `length` grows, past the end when a larger index is written): `i in a`, `Object.keys` and for-in leave them out, and `forEach`, `map`, `filter`, `some`, `every` and `reduce` skip them (`map` keeps the hole). `mustache` deletes the tokens of a line that holds only a section tag, so every section tag left a blank line in a prompt. `indexOf`, `find`, `sort`, `slice` and `concat` do not treat holes specially yet.

### 67. Promise reactions take the same number of microtask ticks as in Node

- **Branch:** `fix/not-a-function-name` (8beb4f0)
- **Ready:** yes
- **Test:** `test/e2e/promise-tick-counts.test.ts`

> - A reaction on a pending promise went through a .NET `Task.ContinueWith` hop, so every `await` took one tick more than in Node (`await leaf()` 3 ticks, Node 2; a `.then` chain 7, Node 4), and following a promise took one tick less than the spec (`return promise` in an async function 2, Node 3). Reactions now wait in a list and are queued as microtasks when the promise settles, and resolving with a promise calls its `then` from a microtask (§27.2.2.2). Twelve cases match Node's counts. Code that races a queue of callbacks depends on this: LangChain runs callback handlers on a concurrency-1 `p-queue`, and a test that checks a handler's effect right after an await saw 0 where Node saw 1 (`decisions` base, the run collector, the LLM cache). Not matched: `for await` over an async generator takes 7 ticks (Node 6, from Babel's generator helper), and the native async path printed nothing for the test program.

### 68. An Error given no message has no own message property

- **Branch:** `fix/not-a-function-name` (03fee8d)
- **Ready:** yes
- **Test:** `test/e2e/error-message-getter-on-subclass.test.ts`

> - `new Error()` defined an own `message` of the empty string, which hid a `message` getter on the prototype of a class that extends Error and calls `super()` with no argument. Spec §20.5.1.1 creates the own property only when the message is not undefined. zod 3's `ZodError` does exactly this, so `error.message` was empty and a tool's "Details:" lost its issues. `new Error("")` still has an own empty message.

### 69. An optional chain short-circuits as a whole

- **Branch:** `fix/not-a-function-name` (43687a3)
- **Ready:** yes
- **Test:** `test/e2e/optional-chain-short-circuit.test.ts`

> - `a?.b.c.d` lowered the `?.` link only: when `a` was nullish the link gave undefined and the links after it ran on that (`Cannot read properties of undefined (reading 'd')`). Spec §13.3.9 skips the rest of the chain. The links that follow (`.c`, `[k]`, `.f(x)`, `?.(x)`) are now applied inside the null check, and a parenthesized chain still ends it (`(a?.b).c` throws, as in Node). zod 4's `objectProcessor` reads `def.catchall?._zod.def.type`, so every `toJSONSchema` of an object failed. This is item 62 for the links after the first.

### 70. A nullable number in a JS file is not a double

- **Branch:** `fix/not-a-function-name` (50a2823)
- **Ready:** yes
- **Test:** `test/e2e/js-nullable-number-param.test.ts`

> - A compilation with any `.js` input ran TypeScript without `strict`, so `number | null` and `number | undefined` were read as `number`, and the emitter handled such a value as a double: `null` came back as 0 and `undefined` as NaN. `z.number().nullable().transform((v) => v).parse(null)` gave 0, which turned `confidence: null` into `confidence: 0` in `parseClassifierResponse`. `strictNullChecks` is now on for every compilation (`strict` stays off for JS), so such a union stays dynamic. The IL of the SDK changes: values that were typed as numbers by that collapse are now dynamic.

### 71. Promise.prototype.finally awaits its callback's result

- **Branch:** `fix/not-a-function-name` (46c7b4b)
- **Ready:** yes
- **Test:** `test/e2e/promise-tick-counts.test.ts` (two cases and three value checks added)

> - `p.finally(f)` was `then` with callbacks that called `f` and passed the value on directly. Spec §27.2.5.3 wraps `f`'s result in a promise and passes the value on from its `then`, so a `finally` takes five ticks in Node (`await leaf().finally(() => {})`) and took three here. A callback that returns a promise now also delays the value until it settles. The values and reasons still pass through, and a throwing callback replaces them. p-queue, which LangChain's callbacks run on, uses `finally`.

### 72. A class constructor does not inherit the const names of what was emitted before it

- **Branch:** `fix/not-a-function-name` (28e8e8f)
- **Ready:** yes
- **Test:** `test/e2e/const-names-do-not-leak-between-modules.test.ts`

> - The emitter kept the names of `const` declarations in a set that a function resets on entry, but a class's `$new_X` method did not reset it. A field initializer or constructor body that assigned to a module-level `let n` threw `TypeError: Assignment to constant variable 'n'` whenever a `const n` had been emitted earlier (the module's own init, or another module). A test double with a field like `name = fake-${n++}` is a common shape. The set is now fresh for the constructor and restored after it, and reset at the start of each module.

### 73. A call to a function named like an Object.prototype method emitted no code

- **Branch:** `fix/not-a-function-name` (9633129)
- **Ready:** yes
- **Test:** `test/e2e/call-named-like-object-prototype-method.test.ts`

> - `emitCall` looked the callee's name up in a plain object of runtime helpers, so a call to the module's own function named `hasOwnProperty`, `toString`, `valueOf` or `constructor` found the method of `Object.prototype` there, ran it instead of emitting a call, and left the stack empty: the method failed as "invalid program". `fast-json-patch` (the JSON diff parser of `@langchain/core`) has a `hasOwnProperty` helper, so a streamed JSON diff crashed. The lookup is now for own keys only.

### 74. A constructor in a class expression read the arguments of the function around the class

- **Branch:** `fix/not-a-function-name` (761e6e9)
- **Ready:** yes
- **Test:** `test/e2e/super-spread-arguments-class-expression.test.ts`

> - A class expression is lowered to a function that declares the class. The closure analysis counted `this` as the constructor's own but not `arguments` or `new.target`, so it captured them from that function: `super(...arguments)` passed on the parent class instead of what the constructor was given. A class declaration was right. LangChain's `BaseTracer` has this shape.

### 75. new Set and new Map read any iterable

- **Branch:** `fix/not-a-function-name` (88d3c77)
- **Ready:** yes
- **Test:** `test/e2e/set-map-from-iterable.test.ts`

> - `new Set(x)` was empty, with no error, when `x` was another set, a string, a generator or `map.keys()`: it called the iterator object as if it were its `next` method, inside a catch that dropped the error. `new Map(x)` read arrays only. Both now read any iterable and throw a TypeError for what is not one.

### 76. A runtime method that throws, AbortSignal.any and abort reasons

- **Branch:** `fix/not-a-function-name` (d0bbcac)
- **Ready:** yes
- **Tests:** `test/e2e/bound-method-throw-rejects-async-function.test.ts`, `test/e2e/abort-signal-any.test.ts`

> - Methods of runtime classes are called through reflection, which wrapped what they threw in a `TargetInvocationException`: an async function that called `signal.throwIfAborted()` crashed its microtask instead of rejecting, and whoever awaited it hung. The exception now passes through as it is.
> - `AbortSignal.any` is there, and gives the reason of the source signal itself. The default reasons of `abort()` and `timeout()` are errors named `AbortError` and `TimeoutError`, not strings.

### 77. Nested functions read a module function's own name, and a TypeScript `this` parameter is dropped

- **Branch:** `fix/not-a-function-name` (6f70c4d)
- **Ready:** yes
- **Tests:** `test/e2e/module-function-own-name-in-closure.test.ts`, `test/e2e/typescript-this-parameter.test.ts`

> - A closure inside a module function that mentioned the function itself read an empty slot. A `this` parameter, which exists for the type checker only, took the place of the first argument.

### 78. A proxy of a function can be called and constructed

- **Branch:** `fix/not-a-function-name` (2633c66)
- **Ready:** yes
- **Test:** `test/e2e/proxy-of-function.test.ts`

> - `new Proxy(fn, …)` was an ordinary object: calling it failed, `typeof` gave `object`, and the `apply`, `construct` and `ownKeys` traps were not used.

### 79. Generator functions have the prototype of their kind

- **Branch:** `fix/not-a-function-name` (cbc76a5, 46f4a57)
- **Ready:** yes
- **Tests:** `test/e2e/generator-function-kinds.test.ts`, `test/e2e/async-generator-function-names.test.ts`, `test/e2e/generator-function-tagging.test.ts`

> - Libraries recognise a generator function by `Object.getPrototypeOf(function* () {}).constructor`. The async lowering turns generators into plain functions, so nothing matched. They are tagged now, in the product path and the native one.

### 80. AggregateError, Promise.any and `cause`

- **Branch:** `fix/not-a-function-name` (cbc76a5)
- **Ready:** yes
- **Test:** `test/e2e/aggregate-error.test.ts`

> - Both were missing, and `cause` was not an own property.

### 81. BigInt

- **Branch:** `fix/not-a-function-name` (cbc76a5, 46f4a57)
- **Ready:** yes
- **Tests:** `test/e2e/bigint-operations.test.ts`, `test/e2e/bigint-in-untyped-arithmetic.test.ts`

> - `++`, hexadecimal strings, `toString(radix)`, `Number(bigint)`, `BigInt.prototype` and the 64-bit typed arrays were missing or wrong. TypeScript also types `a * b` as a number when both are `any`, and the compiler believed it; LangGraph's XXH3 hash multiplies BigInts that way.

### 82. Array iterators are live

- **Branch:** `fix/not-a-function-name` (46f4a57)
- **Ready:** yes
- **Tests:** `test/e2e/array-growing-while-iterated.test.ts`, `test/e2e/circular-arrays.test.ts`

> - A `for…of` loop walked over a copy, so elements pushed in the loop were not visited. `join` follows the specification for null, undefined and an array inside itself.

### 83. Response bodies

- **Branch:** `fix/not-a-function-name` (46f4a57)
- **Ready:** yes
- **Test:** `test/e2e/response-bodies.test.ts`

> - `new Response(stream)` had no body, and neither did one from a typed array; `headers` were dropped; reading a body twice did not fail.

### 84. Numbers wrap to integers modulo 2^32

- **Branch:** `fix/not-a-function-name` (46f4a57)
- **Ready:** yes
- **Test:** `test/e2e/integer-conversions.test.ts`

> - Typed arrays, `DataView` and the bitwise operators used a .NET cast, which saturates. SHA-1, and so every UUID v5, came out wrong.

### 85. Field initializers and computed keys capture variables

- **Branch:** `fix/not-a-function-name` (46f4a57)
- **Ready:** yes
- **Tests:** `test/e2e/field-initializers-in-closures.test.ts`, `test/e2e/computed-object-keys-in-closures.test.ts`

> - A nested function that used a variable only in `{ [name]: … }`, or a nested class that used one only in a field initializer, failed with "name is not defined".

### 86. A class declared in an async function survives an await

- **Branch:** `fix/not-a-function-name` (46f4a57)
- **Ready:** yes
- **Test:** `test/e2e/classes-in-async-functions.test.ts`

> - regenerator moves variables out of the steps of the function but left class declarations in one step.

### 87. Strings with NUL and lone surrogates

- **Branch:** `fix/not-a-function-name` (46f4a57)
- **Ready:** yes
- **Test:** `test/e2e/strings-with-nul-and-lone-surrogates.test.ts`

> - An IL string literal ends at NUL, so `"a\0b"` was `"a"`. Such strings are written as bytes. Iteration goes by code point.

### 88. A typed numeric function returned garbage

- **Branch:** `fix/not-a-function-name` (4155aca)
- **Ready:** yes
- **Test:** `test/e2e/typed-numeric-functions.test.ts`

> - A module function whose parameters and body are all numbers has a second version that keeps everything as a float64. It was also made for bodies with negation, bitwise operators, `?:` or a module variable, for which there is no such code, so `function neg(a: number): number { return -a; }` returned a value like 6.1e-310. A parameter named like a module variable crashed. `<=` and `>=` were true for `NaN`.
> - LangChain's published JavaScript has no type annotations and does not reach this; typed TypeScript does.

### 89. The `arguments` object is made only for a function that can read it

- **Branch:** `fix/not-a-function-name` (6e9d5cd)
- **Ready:** yes
- **Test:** `test/e2e/arguments-object.test.ts`

> - It was built on every call of every ordinary function, which took over half the time of a small LangGraph run. The time from `invoke` to the first node went from about 11 ms to 7 ms, warmed up.

### 90. Methods in an async function keep their variables to themselves

- **Branch:** `fix/not-a-function-name` (77868dc and 26cf0d8)
- **Ready:** yes
- **Tests:** `test/e2e/methods-nested-in-async-functions.test.ts`, `test/e2e/methods-in-awaited-and-yielded-objects.test.ts`

> - Regenerator expects classes and object methods to be compiled away before it runs. In an async or generator function it moved the variables of nested methods, and the `_this` Babel adds to async ones, out to that function. Concurrent and recursive calls of such a method shared them, without an error.
> - `lowerAsync` puts a marker in place of each nested method body while regenerator rewrites the function, and puts the bodies back by marker. By marker and not by node, because regenerator copies some nodes; the first commit did not, and emptied the methods of an awaited object. A body that does not come back stops the compilation.

### 91. Every built-in prototype has a `constructor`

- **Branch:** `fix/not-a-function-name` (c253ba5)
- **Ready:** yes
- **Test:** `test/e2e/builtin-constructors.test.ts`

> - `new Set().constructor` was `Object`, so code that goes by `value.constructor.name` took a set for a plain object.
> - The realm links each built-in constructor to its prototype. `Symbol.prototype.constructor` is still missing.

### 92. Errors thrown by the runtime have no enumerable properties

- **Branch:** `fix/not-a-function-name` (c253ba5)
- **Ready:** yes
- **Test:** `test/e2e/runtime-error-properties.test.ts`

> - `name`, `message`, `stack` and `constructor` of such an error showed up in `Object.keys` and in a spread.
> - They are defined as not enumerable.

### 93. Typed arrays, functions and small objects cost less

- **Branch:** `fix/not-a-function-name` (c253ba5)
- **Ready:** yes
- **Test:** `test/e2e/typed-array-objects.test.ts`

> - A typed array stored every element as a property, every function got its prototype object at once, and every object a hash table.
> - Elements are read from the buffer, the prototype is made when it is first read, and an object gets a hash table from its ninth property. The first node of a small LangGraph graph starts after about 5 ms once warm, 7 ms before.

### 94. The object of a call, an optional link and `??=` is evaluated once

- **Branch:** `fix/not-a-function-name` (84e972a)
- **Ready:** yes
- **Tests:** `test/e2e/optional-chain-evaluates-once.test.ts`, `test/e2e/method-chain-evaluates-once.test.ts`, `test/e2e/logical-assignment.test.ts`, `test/e2e/long-call-chains.test.ts`

> - `f()?.g()` called `f` twice, and each further link doubled that; `f().x++` and `f()["x"] ||= 1` evaluated `f()` twice as well. `??=`, `||=` and `&&=` always assigned, also when the value stayed.
> - Where `super` is rewritten, the rewriting lost that the receiver is the object of the callee, so a chain on `super` in a constructor's arrow function threw "super is not defined".
> - Compiling took twice as long per link: `a.b().c()` has `a.b()` in its tree twice, and every pass visited both. A chain of 40 calls did not finish.
> - `a?.#p()` called a property named `p`, and `delete a?.b` deleted nothing.

### 95. A member's own variables shadow those around its class

- **Branch:** `fix/not-a-function-name` (e5bae7a)
- **Ready:** yes
- **Tests:** `test/e2e/method-local-shadows-outer.test.ts`, `test/e2e/method-local-shadows-outer-function.test.ts`

> - A method of a class inside a function captured every outer variable whose name occurs in it, also when it declares one of that name. Minified code does that all the time.
> - A field initializer runs in the constructor and shared the names of its parameters and locals.

### 96. Loops in a file without async functions get their scopes

- **Branch:** `fix/not-a-function-name` (e5bae7a)
- **Ready:** yes
- **Test:** `test/e2e/loop-scopes-in-synchronous-files.test.ts`

> - `lowerAsync` rewrote only files with an async or generator function. In the others a function has one variable per name, so closures made in a `for…of` loop all saw its last value, and the loop's variable overwrote an outer one of the same name.
> - Files where that matters go through Babel's block scoping now, and nothing else of it.
> - `for (target of …)` with a target that is not a declaration did not assign to it.

### 97. `TextDecoder` decodes a stream

- **Branch:** `fix/not-a-function-name` (84e972a)
- **Ready:** yes
- **Test:** `test/e2e/text-decoder-stream.test.ts`

> - It ignored `{ stream: true }`, so a character split over two chunks came out as replacement characters. That includes the text of a streamed model answer. It also ignored `fatal`, `ignoreBOM`, the encoding, and the element size of the array.

### 98. `__proto__: value` in an object literal sets the prototype

- **Branch:** `fix/not-a-function-name` (84e972a)
- **Ready:** yes
- **Test:** `test/e2e/proto-in-object-literal.test.ts`

> - It defined a property of that name.

### 99. Timeout signals and timers run on the script's thread, in order

- **Branch:** `fix/not-a-function-name` (ce370e7)
- **Ready:** yes
- **Test:** `test/e2e/timers-on-the-script-thread.test.ts`

> - `AbortSignal.timeout` called its listeners on a thread-pool thread, at the same time as the script. It looked for the event loop of that thread, which has none.
> - Timers due at the same millisecond fired in any order.
> - A cleared timer kept the process alive until it was due. A timeout signal keeps no process alive, as in Node.

### 100. `AbortSignal` is an `EventTarget`, and `EventTarget` follows its options

- **Branch:** `fix/not-a-function-name` (ce370e7)
- **Ready:** yes
- **Tests:** `test/e2e/event-target.test.ts`, `test/e2e/abort-signal-events.test.ts`

> - `once`, `signal`, `capture`, objects with `handleEvent`, `onabort` and the target of an abort event were missing.
> - All signals that follow an aborted one are marked as aborted before any listener runs.
> - The prototype of a built-in class was built twice when a class that extends it came first, so `instanceof` failed.

### 101. `fetch` follows its signal, and `fs/promises` settles

- **Branch:** `fix/not-a-function-name` (ce370e7)
- **Ready:** yes
- **Test:** `test/e2e/fetch-abort-and-file-promises.test.ts`

> - `fetch` looked for its signal in a place that is never set, so an aborted request went on. It failed with a string and not with `TypeError: fetch failed`, and the process could end before the answer.
> - `mkdir`, `readdir`, `rm`, `unlink`, `access`, `appendFile`, `copyFile`, `rename`, `mkdtemp` and `realpath` of `fs/promises`, and `dns.reverse`, never settled: same cause as item 99.

### 102. The files Babel has rewritten are kept on disk

- **Branch:** `fix/not-a-function-name` (8010463)
- **Ready:** yes
- **Test:** `test/e2e/lower-async-cache.test.ts`

> - With `TSCLR_CACHE=<folder>` the compiler reuses the result for a file it has seen. Without the variable nothing changes.

### 103. Lowered async functions run on a C# helper

- **Branch:** `fix/not-a-function-name` (33bb28d)
- **Ready:** yes
- **Test:** `test/e2e/lowered-async-edge-cases.test.ts`

> - Babel put a copy of its generator helper into every module. Compiled, starting one async call took about 20 µs, most of it in that helper. `Async/Regenerator.cs` does the same work in C#.
> - The IL of the whole library went from 477 to 410 MB.

### 104. .NET suspends async functions and generators itself

- **Branch:** `feat/runtime-async`
- **Ready:** no. It needs .NET 11, and it builds on `--lower-async` (#3)
- **Test:** `test/e2e/runtime-async.test.ts`, `generators.test.ts`, `async-generators.test.ts`, `await-in-handlers.test.ts`, `async-loop-closures.test.ts`, `suspended-functions-with-number-parameters.test.ts`, `return-inside-try-in-constructor.test.ts`

> - The body of an async or generator function is now a `cil managed async` method (runtime async of .NET 11), and no longer a state machine made by Babel. `await` waits for the promise, `yield` for the generator object.
> - Babel's part is smaller: it moves `await` and `yield` out of `catch` and `finally`, where .NET cannot suspend, and gives loops their scopes. Its regenerator and the C# helper of item 103 are gone.

### 105. Awaits and yields take as many ticks as in Node

- **Branch:** `feat/runtime-async`
- **Ready:** yes
- **Test:** `test/e2e/async-function-ticks.test.ts`, `generator-ticks.test.ts`

> - The order of LangChain's stream events depends on it. Generators follow the steps of the specification, `yield*` and `return()` included.
> - Known difference: `return()` with a promise that rejects, while a `yield*` runs. Node passes the promise on as a value; here it throws into the generator, as the specification says.

### 106. Names and values in the wrong place

- **Branch:** `feat/runtime-async`
- **Ready:** yes
- **Test:** `test/e2e/object-rest-keys.test.ts`, `key-order-and-index-reads.test.ts`, `class-shadowed-module-variable.test.ts`, `instruction-names.test.ts`

> - `const { [symbol]: x, ...rest } = o` left the symbol in `rest`, and a quoted key read as undefined. LangChain drops its trace policy this way.
> - In `{ [a()]: b() }` the value was evaluated before the name.
> - Reading past the end of an array of numbers into a variable gave `NaN` instead of `undefined`.
> - A method of a class in a function read the module's variable when a local had the same name.
> - A variable named like an instruction (`rethrow`, `box`) did not assemble.

### 107. Functions, objects and calls cost less

- **Branch:** `feat/call-arguments`, on top of `feat/runtime-async`
- **Ready:** no. It needs item 104 first
- **Test:** `test/e2e/built-in-members.test.ts`, `call-arguments-are-kept.test.ts`, `calls-around-yields.test.ts`, `calls-in-calls.test.ts`, `conditions.test.ts`, `own-properties.test.ts`

> - What a running call knows about itself is in one object per thread, not in five thread-static fields. The properties of a function, and the text of an error's stack, are made when something reads them.
> - The properties of an object are in an array, with a hash table only from nine properties on. A property read remembers the place where it last found the name, which also helps with another object made by the same code.
> - C# methods behind built-in objects are called through delegates instead of reflection.
> - Less IL: a call needs one local instead of two or three, a condition gives a bool instead of a JavaScript value, and property names and caches need no static constructor.

### 108. Arguments and setters

- **Branch:** `feat/call-arguments`
- **Ready:** yes, the fixes do not need the rest of the branch
- **Test:** the tests of item 107

> - `f(a, b = g(1, 2, 3), c)` lost `c`: the call in the default value used the same array for its arguments.
> - A property of an object literal called a setter of the prototype; it has to make a property.
> - `array["01"] = x` set element 1.

### 109. TypeScript 7.1

- **Branch:** `feat/typescript-7`, on top of `feat/call-arguments`
- **Ready:** no. It changes how the compiler is started and what it depends on, which is upstream's choice
- **Test:** the whole suite; the IL of the library is the same as with 5.9 but for one function (see [build speed](build-speed.md#typescript-71))

> - TypeScript 7 parses the files and answers the questions about types, in a process of its own. `src/TsClr/syntax.ts` gives its syntax trees under the names the compiler used before.
> - Questions about types are collected and sent together, because each message to the other process costs time.
> - `ts-node` needs the old API, so `node -r ./src/TsClr/register.cjs` runs the compiler from its sources now.
> - TypeScript 7.1.2 drops a U+FEFF at the start of a string literal. The workaround replaces a private field of its API, and stops with a message when the field is not there.

### 110. Variables of blocks and default values

- **Branch:** `fix/variable-scopes`, on top of `feat/typescript-7`
- **Ready:** yes, the fixes do not need the rest of the branch
- **Test:** `test/e2e/default-values-scope.test.ts`, `top-level-block-closures.test.ts`, `block-variable-names.test.ts`

> Some of these gave a wrong value without an error:
>
> - A function in a default value did not see the other parameters: in `(x, y = [1].map((z) => z * x)) => y`, `x` was undefined.
> - A default value did not see what a destructured parameter before it declares (`({ a }, b = a)`), and saw the variables of the function body instead of those outside.
> - In a file without async functions, generators or functions made in loops, a function inside a block that declares a name of that block again read the block's variable: `{ const k = 1; function f() { const k = 2; return k; } f(); }` gave 1. The same went for a `for...of` variable and for the name of a `catch` parameter.
>
> And these threw an error:
>
> - A function did not see a `let` or `const` of a block at the top level of a module, and a function of the module did not see a `var` in a statement there.
> - A function in a nested block did not see itself, and could not be called before its declaration.
> - Assigning to a variable of a destructured parameter, `super` in a default value, `super` in an arrow function of a static method if the class is in a function, a pattern in `catch`, a rest parameter that is a pattern, and a pattern as the parameter of an object's setter.
>
> Three routines renamed the variables of blocks, and only one of them followed the rules of inner scopes. There is one now, in `src/TsClr/lowering/scopes.ts`.

### 111. Numbers are kept in the value itself

- **Branch:** `feat/unboxed-numbers`, on top of `fix/variable-scopes`
- **Ready:** yes, but it touches the layout of every value, so upstream should want it first
- **Test:** `test/e2e/number-values.test.ts` (Node's output at the edges: NaN, -0, infinities, mixed types, BigInt), and the whole suite

> - Every number outside -128..1000 was an object on the heap. A `JSValue` is still 16 bytes, but holds the number in its own 64 bits. The measurements are in [build speed](build-speed.md#numbers).
> - The operators and comparisons first look whether both sides are numbers; before, they first looked for a BigInt and converted both sides.
> - `array[i]` and `array.length` are read without a property lookup.
>
> Two wrong answers fixed on the way: `[NaN].includes(NaN)` was false, and `Map` and `Set` took two equal BigInts for different keys.

### 112. Use before declaration, built-in parents and other known gaps

- **Branch:** `fix/known-gaps`, on top of `feat/unboxed-numbers`
- **Ready:** yes
- **Test:** `test/e2e/use-before-declaration.test.ts`, `built-in-subclasses.test.ts`, `object-literal-order.test.ts`, `error-names.test.ts`, `static-initializers.test.ts`, `unhandled-rejections.test.ts`

> - Reading a `let`, `const` or class of a function or block before its declaration has run gave undefined, also from a function inside. It is a ReferenceError now, and assigning to a `const` from anywhere is a TypeError, both with Node's message.
> - In `{ get a() { return 1; }, a: 2 }` the getter won. The properties of an object literal are now made in the order of the source, and the last one of a name stays.
> - An error had an own property `name`, and `this.name = "MyError"` in a subclass did not make an enumerable one. The name is on the prototype now.
> - In `static x = super.method()`, `super` was not defined. `this` and `super` in a static field now mean the class and its parent.
> - A class that extends `Array`, `Map`, `Set`, `WeakMap`, `Promise` or `EventTarget` did not work: `super()` copied the properties of the object the parent had made, but not what it holds. That object is now the instance.
> - A promise of a subclass is now asked through its `then`, which the subclass may have replaced. `resolve` and `reject` of a subclass make one of that subclass, and `Symbol.species` exists (only `then` of a promise asks for it).
> - `process.on("unhandledRejection")` and `"rejectionHandled"` are called, after the microtasks of a turn of the event loop, as in Node.
>
> The first one is a pass over the source, `src/TsClr/compiler/early-access.ts`. It looks for uses that can run before the declaration, and only those get a check. In the 480 JavaScript files of LangChain's packages it finds 19 of them, in 11 files, and takes 0.3 to 0.4 seconds for all 480 files. Babel's own option for this (`tdz`) adds about 10,000 checks to the same packages and makes the text that the compiler gets 20% longer.

### 113. Iterator steps, property names and method calls cost less

- **Branch:** `feat/hot-paths`, on top of `fix/known-gaps`
- **Ready:** no. It builds on item 107
- **Test:** `test/e2e/hot-paths.test.ts`

> - What `next()` of a built-in iterator or generator returns keeps `value` and `done` in fields. It gets properties only when something treats it as another object.
> - An object with 9 to 100 properties finds a name with a table of bytes instead of a `Dictionary`, and spread copies from a plain object without a list of its keys.
> - A property read remembers the place of a name on a prototype too, and `obj.name()` reads its function that way. `"text".split(",")` calls the function of the prototype; before, each such call made a function bound to the string.
> - `crypto.getRandomValues` takes small amounts from a buffer of 4 KB.

Median of three runs of 4 seconds per case, the two builds in turn, on 8 logical processors with 6 GB, while other work ran on the machine. Both are without items 111 and 112:

| Case | Before | After | Node 24 | Allocated before | After |
|---|---|---|---|---|---|
| Spread an object | 0.29 µs | 0.17 µs | 0.08 µs | 0.8 KB | 0.7 KB |
| Await a promise | 0.43 µs | 0.43 µs | 0.09 µs | 1.9 KB | 1.9 KB |
| Create a message | 1.23 µs | 1.09 µs | 0.13 µs | 3.0 KB | 2.3 KB |
| Format a prompt | 25.6 µs | 21.9 µs | 4.1 µs | 54 KB | 39 KB |
| Chain of three | 134 µs | 112 µs | 21 µs | 170 KB | 135 KB |
| Stream the chain | 330 µs | 293 µs | 47 µs | 299 KB | 252 KB |
| Graph, 10 steps | 11.1 ms | 9.5 ms | 1.3 ms | 10.2 MB | 7.5 MB |

### 114. Babel on worker threads, and getters of array classes

- **Branch:** `feat/build-time`, on top of `feat/hot-paths`
- **Ready:** the getter, yes. The threads build on the cache of item 102
- **Test:** `test/e2e/lower-all.test.ts`, `built-in-subclasses.test.ts`

> - Where 40 files or more are not in the cache, up to three worker threads help to rewrite the async functions. A file that a thread fails on is done again by the main thread, so the result does not depend on who did it. See [build speed](build-speed.md#nothing-is-downloaded-during-a-build).
> - A getter in a class that extends `Array` got the prototype as `this` and not the array.

### 115. One object for `import * as ns`

- **Branch:** `feat/agent-cost`, on top of `feat/build-time`
- **Ready:** yes
- **Test:** `test/e2e/namespace-import.test.ts`

> Every use of `ns` made a new object with a property for each export, so `ns === ns` was false, and zod, which is written with such imports, had much of its time in it. There is now one object per module, whose properties read the exports: a later change of an export is seen, and an assignment throws as in the language. `ns.name` reads the export without the object.

### 116. The read cache works for built-ins

- **Branch:** `feat/agent-cost`
- **Ready:** yes
- **Test:** `test/e2e/loops-over-iterators.test.ts`

> The cache of item 113 and earlier compares a name with the one in the object by reference. The names of the built-ins (`push`, `map`, `Math`) are made by reflection at the start, so they are equal but other strings: the cache missed every time and looked for the name. The object now keeps the string of the compiled code once it has been found. The value `undefined` is also no longer looked up in the global object where the compiler puts it in itself.

### 117. Loops take the values of built-in iterators directly

- **Branch:** `feat/agent-cost`
- **Ready:** yes
- **Test:** `test/e2e/loops-over-iterators.test.ts`

> Each step of `for...of` over an array, a `Map` or a `Set` called `next()`, made a result object, and read `done` and `value` from it by name. Where the iterator and its `next` are the runtime's own, the loop takes the value itself. A `next` that a program has replaced is still called.

Items 115 to 117 together: one answer of the agent took 7.3 ms instead of 7.9 and allocated 5.6 MB instead of 6.7. See [why it takes longer than in Node](agent-cost.md).

### 118. Packages of OpenAI, Anthropic and MCP: the compiler

- **Branch:** `feat/provider-packages`, on top of `feat/agent-cost`
- **Ready:** no. It builds on earlier items of the fork
- **Test:** `test/e2e/provider-packages.test.ts`

> - `static { }` blocks of a class were dropped without an error. They run now, in order with the static fields.
> - `export const { a, b } = value` exported nothing.
> - CommonJS: a file that only mentions `exports`, or has a variable named `module`, is recognised; an ES bundle that contains CommonJS text is not taken for one; named, namespace and dynamic imports from a CommonJS file work.
> - Re-exports of Node's modules (`export { x } from "node:…"`), `import()` of them, and `node:process` as a module.
> - `#field in object`, and functions whose names are long or not identifiers.
> - `CompileOptions.linked`: an assembly can use the modules of another one that is compiled already. See [build/providers](../build/providers/README.md).

### 119. Packages of OpenAI, Anthropic and MCP: the runtime

- **Branch:** `feat/provider-packages`, on top of `feat/agent-cost`
- **Ready:** the parts that do not need the compiler, yes
- **Test:** `test/e2e/provider-packages.test.ts`, `child_process.test.ts`

> - `Response.clone` (while the body arrives, only with a full `ReadableStream`, as the linked build has) and `Response.bytes`.
> - `fetch` gives the response when its headers arrive, and the body as a stream of `Uint8Array`. It sends bytes, streams and `Headers`. `Request` keeps its options, and it shares one class for bodies with `Response`. `Response.json` writes what `JSON.stringify` writes; it wrote `null` for a member that is undefined.
> - `spawn` with `stdio`, `env`, `cwd`, `shell`, signals, the streams of the child, and `close` after its output has ended.
> - `Buffer` is a `Uint8Array` and takes every view of bytes. Its functions can be listed, for `safer-buffer`.
> - `URL`: setters, live `searchParams`, `canParse`, `parse`, and schemes other than those of the web (`test://item` got a slash at its end).
> - Timers are objects with `ref`, `unref` and `hasRef`, as in Node. `MessageEvent` and `node:diagnostics_channel` (without `tracingChannel`) exist.
> - `EventTarget` called the `on…` property of every object. Of the classes that the runtime has, only `AbortSignal` has such a property in Node, and a class that calls its own `onerror` got it twice.
> - Readable streams work with `for await`. The HTTP server no longer blocks the thread until an async handler is done, `listening` and `close` come after `listen()` and `close()` have returned, and `closeAllConnections` exists.
> - Typed arrays have `copyWithin`, `toSorted`, `toReversed`, `with`, `findLast`, `findLastIndex`, `lastIndexOf` and `reduceRight`, and `set` moves bytes at once. Without `copyWithin` the OpenAI SDK failed on some streams, depending on how the network cut them.
> - `Symbol.hasInstance` of functions, `[` inside a character class of a regular expression, `Object.fromEntries` of any iterable.

### 120. Less work for properties, calls and promises

- **Branch:** `feat/single-thread`, on top of `feat/provider-packages`
- **Ready:** yes, but it is better split
- **Test:** `test/e2e/runtime-shortcuts.test.ts`

> Nothing a program can see changes.
>
> - A property that is writable, enumerable and configurable, as nearly all are, is kept as its value. Its descriptor is made when something asks for it.
> - Most names that an object does not have are known to be missing by one bit: a method is looked for in the object before its prototype.
> - A call saves and puts back `new.target` and the closure only when they change, and looks at the size of the stack every eighth level.
> - The event loop queues a callback with its context instead of a closure. A promise makes a .NET task only when `Task` is read.
> - Typed arrays compared the name of their type at every read and write. Bitwise operators check for NaN only where one can come out.
> - A loop over an array makes its iterator without reading and calling `Symbol.iterator`, as long as a program has not replaced it. `shift` moved every element twice.

### 121. Gaps in array literals, and other differences from Node

- **Branch:** `feat/single-thread`
- **Ready:** yes
- **Test:** `test/e2e/runtime-shortcuts.test.ts`

> Found by the test of item 120, and wrong before it too.
>
> - `[1, , 3]` had an element at 1 that was undefined, and `shift` filled gaps.
> - Without `lowerAsync`, `await null` and `await undefined` rejected the async function.
> - `Object.assign` left out the characters of a string, and `Object.entries` gave numeric names in the order they were added.
> - `[...array]` took no notice of an iterator that a program has put on the array or on a class that extends `Array`.
> - A variable at the top level called `flags` gave an invalid program.

### 122. Hashes take bytes

- **Branch:** `feat/single-thread-2`, on top of `feat/single-thread`
- **Ready:** yes
- **Test:** `test/e2e/crypto-hash-bytes.test.ts`

> `update()` of `createHash` and `createHmac`, and `crypto.hash`, took only text and read it as UTF-8, so the hash of bytes above 127 was wrong. They take a `Buffer`, any typed array or `DataView`, or text in an encoding, as in Node. A digest is one call of .NET instead of an object of the platform for each. The product uses it for the SHA-1 of version 5 UUIDs (`build/product/replace`).

### 123. Array patterns without result objects

- **Branch:** `feat/single-thread-2`
- **Ready:** yes
- **Test:** `test/e2e/array-pattern-cursor.test.ts`

> `const [a, b] = value` called `next()` for each element and read `done` and `value` from what it returned. A cursor of the runtime now keeps the iterator, its `next` (read once, as the language says; it was read at each step) and whether it is done. It makes no result objects, and reads an array whose iterator nobody has replaced without an iterator. A nested object pattern (`[{ k }]`) evaluated its value twice; it now reads the temporary, which also checks for null as the outer pattern does.

### 124. A host that runs the event loop can be woken

- **Branch:** `feat/single-thread-3`
- **Ready:** yes, an addition to the runtime's API
- **Test:** none in TsClr, which has no tests of the runtime in C#; the provider tests of bielu.langchain.net use it

> A host that runs the loop with `PumpOnce` and waits for work of its own in between could not know when another thread queued a microtask: a network reply, or a .NET continuation. bielu.langchain.net waited 1 ms at a time, which Windows makes 15.6 ms, so each request that JavaScript made took two of those: an agent answer through `ChatOpenAI` took 62 ms against a local server. `EventLoop.Wake` is now called when a thread other than the loop's queues a microtask, and `HasMicrotasks` and `MillisecondsToNextTimer` say how long the host may wait.

### 125. Error.stackTraceLimit as in V8

- **Branch:** `feat/stack-trace-limit`
- **Ready:** yes
- **Test:** `test/e2e/error-stack-trace-limit.test.ts`

> Each new error walked the whole .NET stack, which was 3% of an agent's answer. LangGraph's `EmptyChannelError`, made for each read of an empty channel, sets `Error.stackTraceLimit` to 0 around its construction so that V8 skips the stack, but TsClr had no such property. The `Error` constructor now has `stackTraceLimit`, 10 as in Node; a new error walks the stack only when it is a number above 0 and shows at most that many frames. A value that is not a number leaves the stack with its first line only, where V8 leaves `stack` undefined.

### 126. Keep track of the function that runs only where it is read

- **Branch:** `feat/callee-only-where-read`
- **Ready:** yes
- **Test:** `test/e2e/callee-tracked-only-where-read.test.ts`

> Every call through `JSFunction.Call` saved, set and restored the function that runs, two writes with a GC barrier each, for `arguments.callee`. Only an `arguments` object outside strict mode (its `callee`) and a generator object (it looks at the `prototype` of its function) read it. The compiler marks a function that makes such an `arguments` object with `NeedsCallee`, a generator function is marked when it becomes one, and other calls skip it: 3% fewer instructions and 1 to 2% less time for an agent's answer.

### 127. One object per promise reaction, own names looked at only when they may be there, a plain queue for local microtasks

- **Branch:** `feat/promise-reactions`
- **Ready:** yes
- **Test:** `test/e2e/microtask-order.test.ts`

> Each `then` and `await` made a closure, a delegate for it and a list for the reactions of the promise, and the closure made another delegate when it queued the microtask. Now each is one reaction object, queued as it is, and a promise keeps its first reaction without a list. A method looked for on an object was searched for among the object's own properties first, though it is nearly always on a prototype; the bits of the names the object has had now rule that out first. Microtasks queued on the loop's own thread go into a plain queue instead of a concurrent one; those queued from elsewhere (before the loop runs, from a nested loop, from another thread) are moved behind the local ones at the next microtask, in the order they came, so that none waits for ever; a local one queued after such a one, before that next microtask, can still run first. The new test checks that order against what Node prints, with async functions lowered as LangChain is compiled. Together: 3% less allocation and 1% fewer instructions; the time it saves is too small to measure.

### 128. A cached read of a property that no ordinary object on the way has is undefined at once

- **Branch:** `feat/absent-property-read`
- **Ready:** yes
- **Test:** `test/e2e/absent-property-read.test.ts`

> When the object and all its prototypes were ordinary objects and none had the property, the inline cache said "not found" and the read as usual looked through all of them again before it gave `undefined`. Counted over the agent benchmark, about one cached lookup in seven ended that way (optional fields of LangChain's configs and options). The cache now gives `undefined` itself, and a method looked for on a prototype likewise. A global that does not exist is still a `ReferenceError`: the global object is an ordinary object, so an `undefined` from the cache is checked against it. About 1% less time for an agent's answer.

### 129. A method of an object that surely has no property of its name is looked for on the prototype at once

- **Branch:** `feat/method-on-prototype`
- **Ready:** yes
- **Test:** `test/e2e/method-lookup-on-prototype.test.ts`

> A method is nearly always on a prototype, yet a call first looked through the object itself twice (at the cached place, then again in the search) and made one call more before it went on. For an ordinary object whose bits of names show that it never had a property of that name, the search now starts at its prototype. About 1% less time for an agent's answer.

### 130. The .NET regex of a pattern and its flags is made once

- **Branch:** `feat/regex-translated-once`
- **Ready:** yes
- **Test:** `test/e2e/regexp-shared-pattern.test.ts`

> A regex literal makes a new RegExp each time it is evaluated, and each made a new .NET `Regex`, parsing and translating the pattern again. In the agent benchmark, `uuid5` of LangGraph's checkpoint ids (two literals per call) spent most of its time there. The translated `Regex`, which is immutable, is now kept by pattern and flags (at most 1,024 of them); each RegExp is still its own object with its own `lastIndex`. About 1.8% less time for an agent's answer.

### 131. A global getter that gives undefined runs once

- **Branch:** `feat/global-getter-once`
- **Ready:** yes
- **Test:** `test/e2e/absent-property-read.test.ts`

> Item 128 lets the inline cache give `undefined` for a global that is not there, and `GetGlobal` then read the global again to tell it from one that is there and `undefined`: a getter on the global object that returned `undefined` ran twice. It now only asks whether the global object has the name. The test of item 128 has the case now.

### 132. A promise resolved with another follows it with one reaction

- **Branch:** `feat/promise-follow`
- **Ready:** yes
- **Test:** `test/e2e/microtask-order.test.ts`

> A plain promise resolved with another plain promise queued a microtask that called `then()` with two native functions, and `then()` made a promise that nobody sees. The microtask now adds one reaction to the other promise, which settles the first the way the other settled: the same ticks (§27.2.2.2), three objects fewer. Promises of subclasses and other thenables still go through their `then`. The test has the order Node prints for promises followed while pending, rejected, settled, of a subclass, and returned from an async function. About 1% less time for an agent's answer, with the ReadableStream of the prelude, whose every pull resolves a promise with another.

### 133. The arguments object of a strict function keeps the array until treated as another object

- **Branch:** `feat/lazy-arguments`
- **Ready:** yes
- **Test:** `test/e2e/strict-arguments.test.ts`

> Every call of a strict function that mentions `arguments` made an object with a property map, a name string and a descriptor for every argument, and descriptors for `length` and `callee`: eventemitter3's `emit` does on every event. `StrictArguments` keeps the array and answers reads of `length` and of the elements from it; anything else (a write, a key list, a descriptor, another name) makes the properties as before. The test has what Node prints for reads, writes, key lists, JSON, spread, `slice`, `callee`, descriptors and `in`. About 1.1% less time for an agent's answer, 75 KB less allocated.

### 134. Fewer allocations on common paths, and a string first check in strict equality

- **Branch:** `feat/fewer-allocations`
- **Ready:** yes
- **Test:** none new; the behaviour does not change, and the suite and conformance cover these paths

> `new Set`, `Map`, `Date` and the error constructors are called directly, without a bound method object for each call; a promise resolved with a thenable has its own method, so `Resolve` makes no closure for every other value; reading a property of a string, number or boolean makes no closure; `x === y` with two strings compares them before the type switch. Each was below the bar alone; together about 0.6–0.9% less time for an agent's answer and 132 KB less allocated.

### 135. One delegate per compiled function, and f.call(...) calls f at once

- **Branch:** `feat/shared-delegates`
- **Ready:** yes
- **Test:** `test/e2e/fused-function-call.test.ts`

> Each closure that compiled code made allocated a new delegate to the same static method; the delegate is now made once, kept in a static field and shared. `x.f.call(thisArg, ...)` with one to five arguments looks up `call` as before and, when it is `Function.prototype.call`, calls `f` at once, without the call of `call` and its array of arguments. Each was below the bar alone; together about 0.2–0.9% less time for an agent's answer (measured again with matched runtimes; first reported as 0.7–1.3%) and 108 KB less allocated.

### 136. A property read is a call, not copied into every read

- **Branch:** `feat/outline-get`
- **Ready:** yes
- **Test:** none new; the compiler suite and all conformance packages are unchanged

> `JSValue.GetPropCached`, `GetLength` and `GetPropJSV` were marked to be inlined always, so the JIT copied the check of the inline cache into each property read of compiled code. They are now calls. The JavaScript thread waits for instructions to be fetched most of its time (65% of its cycles, Node 59%), so less code is faster even with the same number of instructions: 20% less machine code for the compiled LangChain (3.46 MB to 2.75 MB), about 2–3% less time for an agent's answer.

### 137. Patterns of names read a plain array directly, and arrays hold their elements themselves

- **Branch:** `feat/arrays-hold-their-elements`
- **Ready:** yes
- **Test:** `test/e2e/array-patterns-of-names.test.ts`; the compiler suite and all conformance packages are unchanged

> An array pattern of only names, such as `[key, value]`, made a cursor object for each array it took apart. When the source is an array whose iterator nobody has replaced, the names now read its elements directly; patterns with defaults, nested patterns or a rest, and all other sources, keep the cursor. `JSArray` kept its elements in a `List`, an object of its own; they are now in the array. An array literal and the pairs of `Object.entries`, `Map` and `Set` keep the .NET array made for them instead of copying it. About 4.5% less time for an answer of an agent, and 141 KB less allocated.

### 138. Numbers as text in another radix without a BigInteger for each digit

- **Branch:** `feat/radix-without-bigint`
- **Ready:** yes
- **Test:** `test/e2e/number-to-radix.test.ts`; the compiler suite and all conformance packages are unchanged

> `Number.prototype.toString` and `BigInt.prototype.toString` with a radix other than 10 divided a `BigInteger` once per digit, whatever the size of the number. Whole numbers of up to 64 bits now get their digits from plain 64-bit divisions; larger ones and the digits after the point are made as before. About 1.5% less time for an answer of an agent, whose ids are written this way.

### 139. Calls of plain functions go straight to their method

- **Branch:** `feat/direct-calls`
- **Ready:** yes
- **Test:** `test/e2e/direct-calls.test.ts`; the compiler suite and all conformance packages are unchanged

> A call by name read the export, noted the call and went through the delegate of the `JSFunction`. It now calls the static method when nothing can tell the difference: the function is declared once at the top level of a strict module and never assigned, is not async and no generator (nor one that `--lower-async` made), reads no variables of a function around it, and uses neither `new.target` nor `arguments.callee`. Every circle of calls keeps one call through a `JSFunction`, and at most eight direct calls follow each other, so that endless recursion still gives a RangeError. The methods are not inlined, so `error.stack` stays complete. About 3.4% less time for an answer of an agent.
>
> Two older faults of calls with seven or more arguments are fixed with it: endless recursion ended the program instead of throwing a RangeError, and a function that had been assigned anew was still called in its old form.

### Seen, not fixed

- A generator object made in a script that is not a module (outside strict mode) does not get the `prototype` of its function: `Object.getPrototypeOf(gen()) === gen.prototype` is false. Found while testing item 126; it was so before it too.
- Without `--lower-async`, `g instanceof outer` is false for a generator object `g` that `outer` made. Found while testing item 139; it was so before it too.
- A method of a class takes `undefined` or `null` as `this` for the global object, as a function outside strict mode does: the body of a class is strict code, so `this` should stay `undefined`.
- Without `--lower-async`, `await` waits where it is: it runs the event loop until the promise settles, so an async function called from other code runs to its end before that code goes on (`f0,f1,sync` where Node prints `f0,sync,f1`), and microtasks queued before it run first. LangChain is compiled with `--lower-async`, where the order is that of Node. Found while testing item 127; it was so before it too.
- A proxy that is the prototype of an object is not asked for a property the object does not have: `Object.create(new Proxy({}, { get: () => "p" })).x` is `undefined`, where Node gives `"p"`. Found while testing item 128; it was so before it too.
- With the `u` flag, a `\u{...}` escape in a pattern is not translated for .NET (a `RegexParseException`), and `.` does not match a character outside the Basic Multilingual Plane (`/^.$/u.test("😀")` is false). Found while testing item 130; it was so before it too.
- `shift`, `push`, `pop`, `unshift` and `sort` change a frozen or sealed array; they should throw a TypeError.
- A comparison function of `sort` that sorts again without end ends the program with a stack overflow instead of a RangeError. Eleven other ways to recurse give the RangeError, with `lowerAsync`; without it, generators that start themselves with `yield*` fail too.
- TypeScript with a syntax error is compiled without a message: `interface Step {` without its `}` went through. Node refused the file.
- `function f(this: T, x)`, a declaration with the type of `this`: a call `o.f(1)` gets a number as `this`. Methods and function expressions are right. JavaScript has no such declaration, so npm packages are not affected.
- Measured before items 115 to 117: `for…in` with `hasOwnProperty` over an object of 60 members takes 47 µs (1.2 µs in Node), `Object.defineProperty` 1.2 µs (0.1 µs).
- `resize` and `transfer` of an `ArrayBuffer`, `blob` and `formData` of a `Response`, `getSetCookie` of `Headers`, `setTime` and most UTC setters of a `Date` are missing.
- A private name is stored by its name alone, so a class and its parent that both have `#x` share it.
- `FormData` as the body of `fetch`, `tracingChannel`, `MessageChannel`, `WebSocket`, `DOMException`, `URLPattern`, `BroadcastChannel` and `Intl` are missing.
- `destroy()` of a response whose headers were not sent gives the client an empty answer with status 200, because `HttpListener` does. A server sees that a client has gone only when it sends something.
- A `URL` without `//` that contains an `@` (`mailto:a@b.c`) takes it for a user name, and the host of an unknown scheme becomes lower case.
- A function in a default value that reads a later parameter before it has a value gets undefined; it should throw a ReferenceError. The same goes for a
  variable of a `switch`, for a variable of a pattern whose default value is not a literal, and, with `lowerAsync`, for a variable at the top level of a module.
- `({ a: { b } = {} } = value)`, an assignment (not a declaration) to a nested object pattern with a default value, gives an invalid program, and `({ a: { b = 1 } } = value)` ignores the default.
- `Object.prototype.toString` gives `[object Object]` for a `Map`, a `Set` and an instance of a class that extends `Error`.
- `{ ..."hi" }` is empty, `true.toString()` gives `[object Boolean]`, `"x".concat.call("y")` uses `"x"`, and an object made with `Object.create(proxy)` does not ask the proxy.
- `map` and the other methods of a class that extends `Array` return a plain array.
- A constructor that returns another plain object: in a subclass its properties are copied, and `this` stays the object that `new` made.
- Without a listener for `unhandledRejection`, a rejection nobody handles is still silent; Node ends the process. A host that calls `EventLoop.PumpOnce` itself, as
  `LangChainRuntime` does, gets no event either: only `RunUntilComplete` reports them.

- An async generator compiled without `lowerAsync` loses the shadowing case of item 44: LangChain's `atee` compiled natively gives `[[],[]]`.
  The product build always lowers, so it is not on this project's way.

- The runtime's `ReadableStream` is a stub: no `pull`, and `reader.read()` returns an object without `then`.
  The linked build replaces it with `web-streams-polyfill` ([prelude](../build/report/prelude.mjs)).

- The `text` getter of an AI message throws `Cannot read properties of undefined (reading 'map')` once compiled; `content` works. The facade reads `content`
  (`textOf` in `dotnet_exports.ts`). The cause is not traced.

- Once compiled, the graph of an agent ends after its first model call when that model's answer was put together from chunks
  (`_streamResponseChunks`, so an `AIMessageChunk` in the state), with no error: the tools node never runs, whether the agent is
  streamed (`stream` in any mode) or invoked with a streaming callback. The same agent runs the whole loop in Node, and in the
  compiled product when the model answers with an `AIMessage` from `_generate`. The facade works around it: `HostChatModel._generate`
  streams from C# itself and returns a whole `AIMessage` when the agent asks for tokens (`bielu_stream`). The cause is not traced.

- Resolving a pending promise with an object runs its reactions later than Node does.

- Without `--lower-async`, `for await` over a hand-written async iterator throws.

- Missing: `String.prototype.substr`, `toLocaleLowerCase`, `toLocaleUpperCase`, `Number.prototype.toPrecision`,
  `toExponential`, and `toLocaleString` on arrays and numbers.

- Compiled without `lowerAsync`, an async arrow function inside an async static method that reads `arguments` fails with
  "arguments is not defined". Iterators of a `Map` or `Set` still walk over a copy, and `Object.prototype.toString` does not know
  `arguments` or an `ArrayBuffer`.

- `TextEncoderStream` and `TextDecoderStream` are missing in the runtime. The [prelude](../build/report/prelude.mjs) of the linked build has them.

- `super["name"]()` in a method of an object literal throws "super is not defined".

- `structuredClone(new Set())` returns a plain object, and `for…in` over a `Set` or `Map` lists `size`.

## Sent upstream

All were open without a review on 2026-12-04.

| Pull request | Branch | What it does |
|---|---|---|
| [#1](https://github.com/davidwhitney/TsClr/pull/1) | `fix/computed-call-receiver` | Keep the receiver on computed method calls (obj[key]()) |
| [#2](https://github.com/davidwhitney/TsClr/pull/2) | `fix/named-function-expression-binding` | Bind a named function expression's own name inside its body |
| [#3](https://github.com/davidwhitney/TsClr/pull/3) | `fix/apply-array-like` | Accept array-likes in Function.prototype.apply and Reflect |
| [#4](https://github.com/davidwhitney/TsClr/pull/4) | `fix/shadowed-function-name` | Let parameters and locals shadow a function name |
| [#5](https://github.com/davidwhitney/TsClr/pull/5) | `fix/for-of-iterator-close` | Close the iterator when a for-of loop is left early |
| [#6](https://github.com/davidwhitney/TsClr/pull/6) | `fix/nested-closure-writes` | Share captured variables through intermediate closure environments |
| [#7](https://github.com/davidwhitney/TsClr/pull/7) | `fix/exported-overload-signatures` | Export an overloaded function once |
| [#8](https://github.com/davidwhitney/TsClr/pull/8) | `fix/switch-nested-break` | Let a nested break leave its switch |
| [#9](https://github.com/davidwhitney/TsClr/pull/9) | `fix/builtin-symbol-iterator` | Expose Symbol.iterator on strings, Map, Set and built-in iterators |
| [#10](https://github.com/davidwhitney/TsClr/pull/10) | `fix/export-default-expression` | Support export default <expression> and export = |
| [#11](https://github.com/davidwhitney/TsClr/pull/11) | `fix/ambient-declarations` | Produce no code for ambient declarations |
| [#12](https://github.com/davidwhitney/TsClr/pull/12) | `fix/derived-field-order` | Initialise a derived class's fields after super() |
| [#13](https://github.com/davidwhitney/TsClr/pull/13) | `fix/namespace-import` | Support import * as ns from a module of the same assembly |
| [#14](https://github.com/davidwhitney/TsClr/pull/14) | `fix/extends-imported-class` | Support extending an imported or built-in parent class |
| [#15](https://github.com/davidwhitney/TsClr/pull/15) | `fix/ctor-default-params` | Apply constructor parameter defaults |
| [#16](https://github.com/davidwhitney/TsClr/pull/16) | `fix/split-empty-separator` | Split on an empty or missing separator like JavaScript |
| [#17](https://github.com/davidwhitney/TsClr/pull/17) | `fix/spread-new-super` | Spread arguments to new and super() |
