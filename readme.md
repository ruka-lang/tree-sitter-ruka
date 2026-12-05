# `tree-sitter-ruka`
[![License: APACHE](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0) |
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

The tree-sitter grammar and highlight queries for the `Ruka` programming language, shared by the editor plugins ([ruka.nvim](https://github.com/ruka-lang/ruka.nvim), [zed-ruka](https://github.com/ruka-lang/zed-ruka)).

The grammar follows the language spec in [`docs/grammar.md`](https://github.com/ruka-lang/ruka/blob/main/docs/grammar.md). It is built for editor highlighting, so it is more lenient than the spec in places; see the header of `grammar.js`.

## Development

Requires the [tree-sitter CLI](https://tree-sitter.github.io/tree-sitter/creating-parsers/1-getting-started.html).

- `tree-sitter generate` regenerates `src/` from `grammar.js`. Commit the generated files: editors compile `src/parser.c` directly.
- `tree-sitter test` runs the parse tests in `test/corpus/` and the highlight tests in `test/highlight/`.
- `python3 scripts/make_highlight_tests.py` regenerates `test/highlight/` from the cases in that script.

`queries/highlights.scm` uses Neovim's capture names. After pushing a change, run `scripts/sync-queries.sh` in `zed-ruka` and update `rev` in its `extension.toml`; Neovim picks the change up on the next `:RukaBuild`.

# License
`Ruka` is distributed under the terms of both the MIT license and the Apache License (Version 2.0). See license-apache and license-mit for details.
