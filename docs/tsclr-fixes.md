# TsClr fixes

Every compiler change this project uses lives on a branch of [bielu/TsClr](https://github.com/bielu/TsClr), one per fix, with a test.
A pull request to [davidwhitney/TsClr](https://github.com/davidwhitney/TsClr) is opened only after approval.

## On the fork only

| Branch | What it does |
|---|---|
| `fix/constructor-rest-param` | Collect a constructor rest parameter into an array |
| `feature/lower-async` | `--lower-async`: rewrite async functions and generators with Babel before compiling |
| `fix/lower-async-operators` | Lower `?.`, `??` and `??=` for `--lower-async`; this also rewrites them outside async functions in the same file. Based on `feature/lower-async`, so it applies only to the fork |
| `poc/shared-construction` | Proof of concept: run a parent constructor on the subclass instance. This is the branch `build/Dockerfile` pins, and it holds all the other fixes |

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
