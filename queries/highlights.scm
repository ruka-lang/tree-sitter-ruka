; Highlight queries for Ruka, using Neovim's capture names.
;
; When several patterns capture the same node, the last one wins in Neovim,
; the tree-sitter CLI, and Zed alike. General patterns therefore come first
; and more specific ones later.

; Comments
; --------

(line_comment) @comment

(block_comment) @comment

(doc_comment) @comment.documentation

; Literals
; --------

(integer) @number

(float) @number.float

(boolean) @boolean

(character) @character

; Only a string's own text and delimiters are string-coloured, so an
; interpolated expression is highlighted as the code it is.
(string_content) @string

(string "\"" @string)

(multiline_string "|\"" @string)

(multiline_line "|" @string)

(escape_sequence) @string.escape

; Names
; -----

(self) @variable.builtin

; Prelude names (`@name`) are values unless they are called.
(prelude_identifier) @variable.builtin

(call_expression
  function: (prelude_identifier) @function.builtin)

(prelude_type
  (prelude_identifier) @function.builtin)

((identifier) @constructor
  (#any-of? @constructor "some" "none" "ok" "err"))

((identifier) @type.builtin
  (#match? @type.builtin "^(int|uint|float|[iu][0-9]+|f32|f64|bool|rune|string|void|never|type)$"))

((type_identifier) @type.builtin
  (#match? @type.builtin "^(int|uint|float|[iu][0-9]+|f32|f64|bool|rune|string|void|never|type)$"))

((type_identifier) @type
  (#not-match? @type "^(int|uint|float|[iu][0-9]+|f32|f64|bool|rune|string|void|never|type)$"))

(scoped_type
  (identifier) @module)

(label
  (identifier) @label)

(break_expression
  label: (identifier) @label)

(continue_expression
  label: (identifier) @label)

; Declarations
; ------------

(declaration
  name: (identifier) @type
  value: [
    (record_type)
    (variant_type)
    (interface_type)
  ])

(local_declaration
  pattern: (identifier) @type
  value: [
    (record_type)
    (variant_type)
    (interface_type)
  ])

(declaration
  name: (identifier) @function
  !receiver
  value: (function_expression))

(local_declaration
  pattern: (identifier) @function
  !receiver
  value: (function_expression))

(declaration
  name: (identifier) @function.method
  receiver: (receiver
    .
    (self))
  value: (function_expression))

(local_declaration
  pattern: (identifier) @function.method
  receiver: (receiver
    .
    (self))
  value: (function_expression))

(declaration
  name: (identifier) @function
  receiver: (receiver
    .
    type: (_))
  value: (function_expression))

(local_declaration
  pattern: (identifier) @function
  receiver: (receiver
    .
    type: (_))
  value: (function_expression))

(parameter
  name: (identifier) @variable.parameter)

(named_type_parameter
  name: (identifier) @variable.parameter)

(named_argument
  name: (identifier) @variable.parameter)

; Types
; -----

(record_field
  name: (identifier) @variable.member)

(variant_tag
  name: (identifier) @constructor)

(interface_method
  name: (identifier) @function.method)

(field_initializer
  name: (identifier) @variable.member)

; Calls and fields
; ----------------

((call_expression
  function: (identifier) @function.call)
  (#not-any-of? @function.call "some" "none" "ok" "err"))

(field_expression
  field: (identifier) @variable.member)

(call_expression
  function: (field_expression
    field: (identifier) @function.method.call))

; Keywords
; --------

[
  "const"
  "let"
  "var"
  "test"
  "defer"
] @keyword

[
  "local"
  "move"
  "private"
  "override"
] @keyword.modifier

[
  "record"
  "variant"
  "interface"
] @keyword.type

[
  "if"
  "else"
  "match"
] @keyword.conditional

[
  "while"
  "for"
  "in"
  "break"
  (continue_expression)
] @keyword.repeat

"return" @keyword.return

[
  "async"
  "await"
] @keyword.coroutine

[
  "catch"
  "errdefer"
] @keyword.exception

[
  "and"
  "or"
  "not"
  "as"
] @keyword.operator

; Operators and punctuation
; -------------------------

[
  "="
  "=>"
  "->"
  "|>"
  "=="
  "!="
  "<"
  "<="
  ">"
  ">="
  ".."
  "..="
  "+"
  "-"
  "*"
  "/"
  "%"
  "**"
  "+%"
  "-%"
  "*%"
  "|"
  "^"
  "&"
  "<<"
  ">>"
  "?"
  "!"
  "~"
] @operator

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

[
  ","
  "."
  ":"
] @punctuation.delimiter

; Interpolation braces are also brackets; listed last so they win.
(interpolation
  "{" @punctuation.special
  "}" @punctuation.special)
