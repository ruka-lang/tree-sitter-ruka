/**
 * @file Tree-sitter grammar for the Ruka programming language
 * @license MIT, Apache-2.0
 *
 * Follows ../ruka/docs/grammar.md. The grammar is built for editor
 * highlighting, so it is more lenient than the spec in a few places:
 *
 * - Patterns in `if`/`while` conditions, `for` headers, and `match` arms are
 *   parsed as expressions. Every pattern form there (`#some(x)`, `[a, b]`,
 *   `'a' or 'e'`, `x as y`, open ranges) is also expression syntax, which
 *   avoids a pattern/expression ambiguity the parser can't settle early.
 * - Destructuring patterns in declarations (`let {x, y} = p`, `let [a, b] = xs`)
 *   are parsed as literals for the same reason.
 * - Braces that could be a block or a one-item literal are read as a block
 *   wherever a block is allowed.
 * - What follows `return`, `break`, or `continue` belongs to it only on the
 *   same line, which the external scanner checks as well.
 * - A typed literal's `{` must be on the same line as its type prefix
 *   (`point {…}`), which the external scanner checks, because this parser
 *   does not otherwise see the newline that separates statements.
 * - A type is written where a value goes, and `a!(b)` or `a! & b` reads both as a
 *   result type and as an unwrap, which only the checker can settle. The scanner
 *   goes by how such code is written: see `_error_type`.
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

const PREC = {
  as: 1,
  pipe: 2,
  or: 3,
  and: 4,
  equality: 5,
  comparison: 6,
  range: 7,
  bit_or: 8,
  bit_xor: 9,
  bit_and: 10,
  shift: 11,
  additive: 12,
  multiplicative: 13,
  power: 14,
  unary: 15,
  postfix: 16,
};

const TYPE_PREC = {
  constraint: 1,
  result: 2,
  prefix: 3,
  generic: 4,
};

/**
 * Comma-separated list allowing a trailing comma.
 * @param {RuleOrLiteral} rule
 */
function commaSep(rule) {
  return optional(seq(rule, repeat(seq(',', rule)), optional(',')));
}

module.exports = grammar({
  name: 'ruka',

  externals: $ => [
    $.block_comment,
    $.doc_comment,
    $._string_content,
    $._multiline_content,
    // The `{` of a typed literal: one on the same line as its type prefix.
    $._same_line_brace,
    // A `-` that is first on its line and attached to what follows it: a
    // negation that starts a new statement, not a subtraction from the line
    // above.
    $._line_start_minus,
    // Zero-width: the next token is a `(` or `[` on the same line. A call's
    // `(`, an index's `[`, and a trailing function must follow it, so a `(`
    // or `[` that starts a line begins a new statement.
    $._same_line,
    // Zero-width: something that can begin a value follows on the same line.
    // The value of `return` and `break`, and the label of `continue`, must
    // follow it, so the statement on the next line is not taken for one.
    $._same_line_value,
    // Zero-width, after a `!`: the error type of a result type follows on the
    // same line, as in `int!string` and `int![]u8`, not what goes on after an
    // unwrap.
    $._error_type,
    // Zero-width, after the `]` of an array's type: the type of its items touches
    // it, as in `[]u8`. Without one the brackets are an array.
    $._item_type,
    // Never produced; valid only during error recovery, when the scanner
    // should stay out of the way.
    $._error_sentinel,
  ],

  extras: $ => [/\s/, $.line_comment, $.block_comment, $.doc_comment],

  word: $ => $.identifier,

  conflicts: $ => [
    [$.parameter, $._function_signature],
    [$.function_type],
    [$.parameter, $._expression, $._type_name],
    [$._expression, $._type_name],
    [$._error_binding, $._expression, $.parameter, $._type_name],
    [$._type_name, $.scoped_type],
    [$._expression, $._type],
    [$._expression, $.scoped_type],
    [$.parameter, $._type_name],
    [$.block, $.data_literal],
    // `[n]` is the length of a type when a type follows, and an array otherwise.
    [$._expression, $._counted_array],
    [$._expression, $.field_initializer],
    [$._statement, $._data_item],
    [$._declaration_pattern, $.label],
    [$.function_expression],
    [$.call_expression],
    [$.method_type, $.parenthesized_type],
    [$.receiver, $._type],
    [$.parameter, $._function_signature, $.method_type],
  ],

  rules: {
    source_file: $ => repeat(choice($.declaration, $.test_declaration)),

    // ---------------------------------------------------------------------
    // Declarations
    // ---------------------------------------------------------------------

    declaration: $ => choice(
      seq(
        choice('const', 'private', 'override'),
        choice(
          seq(field('name', $.identifier), optional(field('receiver', $.receiver))),
          field('pattern', choice($.data_literal, $.array_literal)),
        ),
        optional(seq(':', field('type', $._type))),
        '=',
        field('value', $._expression),
      ),
      // A variable of the file: `var`, or `private var`, and one name.
      seq(
        optional('private'),
        'var',
        field('name', $.identifier),
        optional(seq(':', field('type', $._type))),
        '=',
        field('value', $._expression),
      ),
    ),

    receiver: $ => seq(
      '(',
      choice(
        // `self` is a type too, but here it is the receiver of a method.
        prec.dynamic(1, seq(
          optional(choice('var', 'move')),
          $.self,
          optional(seq(':', field('type', $._type))),
        )),
        field('type', $._type),
      ),
      ')',
    ),

    test_declaration: $ => seq(
      'test',
      field('name', $.string),
      field('body', $.block),
    ),

    // A destructuring pattern (`{x, var y}`, `[first, second]`) is written
    // exactly like a literal, so it is parsed as one.
    _declaration_pattern: $ => choice($.identifier, $.data_literal, $.array_literal),

    // ---------------------------------------------------------------------
    // Statements
    // ---------------------------------------------------------------------

    // Preferred over a literal wherever both parse; see the header comment.
    block: $ => prec.dynamic(1, seq('{', repeat($._statement), '}')),

    _statement: $ => choice(
      $.local_declaration,
      $.assignment,
      $.defer_statement,
      $.errdefer_statement,
      $._expression,
    ),

    local_declaration: $ => seq(
      optional('local'),
      choice('const', 'let', 'var'),
      field('pattern', $._declaration_pattern),
      // Type builders declare their type's methods inside the function body.
      optional(field('receiver', $.receiver)),
      optional(seq(':', field('type', $._type))),
      '=',
      field('value', $._expression),
    ),

    assignment: $ => prec.right(1, seq(
      field('left', $._expression),
      '=',
      field('right', $._expression),
    )),

    defer_statement: $ => seq('defer', $._branch),

    errdefer_statement: $ => seq(
      'errdefer',
      optional($._error_binding),
      $._branch,
    ),

    // `(e)` after `catch` or `errdefer`. It reads the same as a parenthesized
    // name, so it is preferred only when more code follows it.
    _error_binding: $ => prec.dynamic(1, seq(optional($._same_line), '(', field('error', $.identifier), ')')),

    // `if`, `while`, `for`, `catch`, `defer`, and `errdefer` take a block or a
    // single expression. Braces here are a block by the spec; a block and a
    // one-item literal read the same, so the block is preferred when both
    // parse. An assignment is a statement, so it is written inside a block.
    _branch: $ => choice($.block, $._expression),

    // After a match arm's `=>`, braces holding a top-level comma are a
    // literal and anything else is a block. Only a literal parses with a
    // comma, so preferring the block gives exactly that rule.
    _arm_body: $ => choice($.block, $._expression),

    // ---------------------------------------------------------------------
    // Expressions
    // ---------------------------------------------------------------------

    _expression: $ => choice(
      $.identifier,
      $.self,
      $.prelude_identifier,
      $.integer,
      $.float,
      $.boolean,
      $.character,
      $.string,
      $.multiline_string,
      $.bare_tag,
      $.data_literal,
      $.array_literal,
      $.typed_literal,
      $.function_expression,
      $.if_expression,
      $.match_expression,
      $.while_expression,
      $.for_expression,
      $.return_expression,
      $.break_expression,
      $.continue_expression,
      $.record_type,
      $.variant_type,
      $.interface_type,
      $.option_type,
      $.reference_type,
      $.array_type,
      $.function_type,
      $.method_type,
      alias($._result_value, $.result_type),
      $.parenthesized_expression,
      $.unary_expression,
      $.async_expression,
      $.binary_expression,
      $.range_expression,
      $.catch_expression,
      $.call_expression,
      $.field_expression,
      $.await_expression,
      $.index_expression,
      $.try_expression,
      $.unwrap_expression,
    ),

    // Wherever a `(` or `[` can begin an expression the marker is accepted
    // and ignored, so the scanner may emit it without knowing the context.
    parenthesized_expression: $ => seq(optional($._same_line), '(', $._expression, ')'),

    unary_expression: $ => prec(PREC.unary, seq(
      choice('not', '-', alias($._line_start_minus, '-')),
      $._expression,
    )),

    // The operand must end in a call; the type checker enforces that, so
    // `async f(x)?` still parses and is reported as a type error.
    async_expression: $ => prec(PREC.unary, seq('async', $._expression)),

    binary_expression: $ => {
      const table = [
        [prec.left, PREC.as, 'as'],
        [prec.left, PREC.pipe, '|>'],
        [prec.left, PREC.or, 'or'],
        [prec.left, PREC.and, 'and'],
        [prec.left, PREC.equality, choice('==', '!=')],
        [prec.left, PREC.comparison, choice('<', '<=', '>', '>=')],
        [prec.left, PREC.bit_or, '|'],
        [prec.left, PREC.bit_xor, '^'],
        [prec.left, PREC.bit_and, '&'],
        [prec.left, PREC.shift, choice('<<', '>>')],
        [prec.left, PREC.additive, choice('+', '-', '+%', '-%')],
        [prec.left, PREC.multiplicative, choice('*', '/', '%', '*%')],
        [prec.right, PREC.power, '**'],
      ];

      return choice(...table.map(([assoc, precedence, operator]) =>
        // @ts-ignore
        assoc(precedence, seq(
          field('left', $._expression),
          field('operator', operator),
          field('right', $._expression),
        )),
      ));
    },

    // Either end may be left open, as in patterns (`..0`, `100..`). A range with
    // its end left open is right-associative, so that an end that follows is
    // taken as its end: statements need nothing between them, so `1..5` could
    // otherwise be the open range `1..` and then `5`.
    range_expression: $ => {
      const operator = choice('..', '..=');

      return choice(
        prec.left(PREC.range, seq($._expression, operator, $._expression)),
        prec.left(PREC.range, seq(operator, $._expression)),
        prec.right(PREC.range, seq($._expression, operator)),
      );
    },

    catch_expression: $ => prec.right(PREC.or, seq(
      field('value', $._expression),
      'catch',
      optional($._error_binding),
      field('body', $._branch),
    )),

    // A trailing function follows the argument list and always writes its
    // parameter list: `timed() () { … }`.
    call_expression: $ => prec(PREC.postfix, seq(
      field('function', $._expression),
      $._same_line,
      field('arguments', $.arguments),
      optional(seq($._same_line, field('trailing', $.function_expression))),
    )),

    arguments: $ => seq('(', commaSep($._argument), ')'),

    _argument: $ => seq(optional(choice('var', 'move')), $._expression),

    field_expression: $ => prec(PREC.postfix, seq(
      field('value', $._expression),
      '.',
      field('field', $.identifier),
    )),

    // `await` is a keyword, so `.await` never lexes as a field name.
    await_expression: $ => prec(PREC.postfix, seq($._expression, '.', 'await')),

    index_expression: $ => prec(PREC.postfix, seq(
      field('value', $._expression),
      $._same_line,
      '[',
      field('index', choice($._expression, alias($._whole_range, $.range_expression))),
      ']',
    )),

    // All of an array, as in `items[..]`.
    _whole_range: _ => '..',

    try_expression: $ => prec(PREC.postfix, seq($._expression, '?')),

    unwrap_expression: $ => prec(PREC.postfix, seq($._expression, '!')),

    // A result type where a value goes: `!int`, `int!string`.
    _result_value: $ => prec(PREC.postfix, choice(
      seq('!', $._type),
      seq($._expression, '!', $._error_type, $._type),
    )),

    // The literal's `{` must be on the same line as its type prefix. Newlines
    // are whitespace to this parser, so without that a literal starting a
    // statement would attach to the expression on the line above.
    typed_literal: $ => choice(
      prec(PREC.postfix, seq(
        field('type', $._expression),
        field('value', alias($._attached_data_literal, $.data_literal)),
      )),
      // After any other expression a `[` on the same line is an index.
      prec.dynamic(1, prec(PREC.postfix, seq(
        field('type', choice($.array_type, alias($._counted_array, $.array_type))),
        field('value', alias($._attached_array_literal, $.array_literal)),
      ))),
    ),

    // A record, or a pattern that takes one apart.
    data_literal: $ => seq('{', commaSep($._data_item), '}'),

    _attached_data_literal: $ => seq(
      alias($._same_line_brace, '{'),
      commaSep($._data_item),
      '}',
    ),

    // An array, or a pattern that takes one apart.
    array_literal: $ => seq(optional($._same_line), $._array_items),

    _attached_array_literal: $ => seq($._same_line, $._array_items),

    _array_items: $ => seq(
      '[',
      choice(
        commaSep(seq(optional(choice('var', 'local')), $._expression)),
        $.comprehension,
      ),
      ']',
    ),

    // `[_]` in front of a literal whose items say their type.
    _counted_array: $ => seq(optional($._same_line), '[', field('size', $.identifier), ']'),

    // A tag without its type: `#empty`, and `#some` in `#some(x)`.
    bare_tag: $ => seq('#', field('name', alias(token.immediate(/[a-zA-Z_][a-zA-Z0-9_]*/), $.identifier))),

    // Builds an array: the value once for each item, or for each item the
    // filter keeps. The pattern is parsed as an expression, as in `for`.
    comprehension: $ => seq(
      field('value', $._expression),
      'for',
      '(',
      optional(seq(field('pattern', $._expression), 'in')),
      field('iterable', $._expression),
      ')',
      optional(seq('if', '(', field('filter', $._expression), ')')),
    ),

    _data_item: $ => choice(
      $.field_initializer,
      seq(optional(choice('var', 'local')), $._expression),
    ),

    field_initializer: $ => seq(
      field('name', $.identifier),
      '=',
      field('value', $._expression),
    ),

    function_expression: $ => prec.right(seq(
      optional('move'),
      field('parameters', $.parameters),
      optional(seq(':', field('return_type', $._type))),
      field('body', $.block),
    )),

    parameters: $ => seq(optional($._same_line), '(', commaSep($.parameter), ')'),

    parameter: $ => seq(
      repeat(choice('local', 'var', 'move', 'const')),
      field('name', $.identifier),
      optional(seq(':', field('type', $._type))),
    ),

    // ---------------------------------------------------------------------
    // Control flow
    // ---------------------------------------------------------------------

    _condition: $ => choice($._expression, $.pattern_condition),

    pattern_condition: $ => seq(
      field('pattern', $._expression),
      '=',
      field('value', $._expression),
    ),

    if_expression: $ => prec.right(seq(
      optional('const'),
      'if',
      '(',
      field('condition', $._condition),
      ')',
      field('consequence', $._branch),
      optional(field('alternative', $.else_clause)),
    )),

    // `else if` needs no rule of its own: an `if` is an expression branch.
    else_clause: $ => prec.right(seq('else', $._branch)),

    while_expression: $ => prec.right(seq(
      optional(field('label', $.label)),
      'while',
      '(',
      field('condition', $._condition),
      ')',
      field('body', $._branch),
    )),

    for_expression: $ => prec.right(seq(
      optional(field('label', $.label)),
      optional('const'),
      'for',
      '(',
      optional(seq(optional('var'), field('pattern', $._expression), 'in')),
      field('iterable', $._expression),
      ')',
      field('body', $._branch),
    )),

    label: $ => seq($.identifier, ':'),

    match_expression: $ => seq(
      'match',
      '(',
      field('value', $._expression),
      ')',
      '{',
      commaSep($.match_arm),
      '}',
    ),

    match_arm: $ => choice(
      seq(
        field('pattern', $._expression),
        optional(seq('if', field('guard', $._expression))),
        '=>',
        field('body', $._arm_body),
      ),
      seq('else', '=>', field('body', $._arm_body)),
    ),

    return_expression: $ => prec.right(seq(
      'return',
      optional(seq($._same_line_value, $._expression)),
    )),

    // `break outer value` reads `outer value` as one expression here, since
    // only the checker knows whether a name is a label.
    break_expression: $ => prec.right(seq(
      'break',
      optional(seq(
        $._same_line_value,
        choice(
          $._expression,
          seq(field('label', $.identifier), $._same_line_value, $._expression),
        ),
      )),
    )),

    continue_expression: $ => prec.right(seq(
      'continue',
      optional(seq($._same_line_value, field('label', $.identifier))),
    )),

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    _type: $ => choice(
      $._type_name,
      $.scoped_type,
      $.generic_type,
      $.prelude_type,
      $.member_type,
      $.option_type,
      $.reference_type,
      $.task_type,
      $.result_type,
      $.array_type,
      $.function_type,
      $.method_type,
      $.record_type,
      $.variant_type,
      $.interface_type,
      $.constraint_type,
      $.parenthesized_type,
      // The type that satisfies an interface, in one.
      $.self,
    ),

    _type_name: $ => alias($.identifier, $.type_identifier),

    // A type reached through one name or several: `vector.t`, `std.json.value`.
    scoped_type: $ => seq(repeat1(seq($.identifier, '.')), $._type_name),

    generic_type: $ => prec(TYPE_PREC.generic, seq(
      choice($._type_name, $.scoped_type),
      $.type_arguments,
    )),

    // A type that the type a call gives declares: `lists.list(int).node`.
    member_type: $ => prec(TYPE_PREC.generic, seq(
      choice($.generic_type, $.prelude_type, $.member_type),
      '.',
      field('name', $._type_name),
    )),

    // A prelude function that builds a type: `$uint(width)`.
    prelude_type: $ => seq($.prelude_identifier, $.arguments),

    type_arguments: $ => seq('(', commaSep($._type), ')'),

    option_type: $ => prec(TYPE_PREC.prefix, seq('?', $._type)),

    // A shared reference, `&point`.
    reference_type: $ => prec(TYPE_PREC.prefix, seq('&', $._type)),

    // A task, `async int`.
    task_type: $ => prec(TYPE_PREC.prefix, seq('async', $._type)),

    result_type: $ => choice(
      prec(TYPE_PREC.prefix, seq('!', $._type)),
      prec.left(TYPE_PREC.result, seq($._type, '!', $._type)),
    ),

    array_type: $ => prec.right(TYPE_PREC.prefix, seq(
      optional($._same_line),
      '[',
      // `[]` grows, `[&]` is a view, `[..]` a range, and `[_]` in front of a
      // literal takes its length from it.
      optional(choice('..', '&', field('size', $._expression))),
      ']',
      $._item_type,
      field('element', $._type),
    )),

    // `move` before it: a function that may be called once. Where `move` could
    // also take a parameter of a function type by move, as in `(move () -> int)`,
    // it does, as the compiler reads it.
    function_type: $ => choice(
      $._function_signature,
      prec.dynamic(-1, seq('move', $._function_signature)),
    ),

    _function_signature: $ => prec.right(seq(
      optional($._same_line),
      '(',
      commaSep(seq(optional(choice('var', 'move')), $._type)),
      ')',
      '->',
      field('return_type', $._type),
    )),

    // A method's type: its receiver's type, then its parameters and result, as in
    // `(var circle) (f64) -> void`.
    method_type: $ => prec.dynamic(1, seq(
      optional($._same_line),
      '(',
      optional(choice('var', 'move')),
      field('receiver', $._type),
      ')',
      $._function_signature,
    )),

    // Grouping, as in `?(void!string)`.
    parenthesized_type: $ => seq(optional($._same_line), '(', $._type, ')'),

    constraint_type: $ => prec.left(TYPE_PREC.constraint, seq($._type, 'and', $._type)),

    record_type: $ => seq('record', '{', commaSep($.record_field), '}'),

    record_field: $ => seq(
      optional('private'),
      field('name', $.identifier),
      ':',
      field('type', $._type),
      optional(seq('=', field('default', $._expression))),
    ),

    variant_type: $ => seq(
      'variant',
      optional(seq('(', field('backing', $._type), ')')),
      '{',
      commaSep($.variant_tag),
      '}',
    ),

    variant_tag: $ => seq(
      field('name', $.identifier),
      optional(seq(':', field('type', $._type))),
      optional(seq('=', field('value', $._expression))),
    ),

    interface_type: $ => seq(
      'interface',
      '{',
      commaSep(choice($.interface_member, $._type)),
      '}',
    ),

    // A method by its method type, or an associated function by its function type.
    interface_member: $ => seq(
      field('name', $.identifier),
      ':',
      field('type', $._type),
    ),

    // ---------------------------------------------------------------------
    // Literals and names
    // ---------------------------------------------------------------------

    identifier: _ => /[a-zA-Z_][a-zA-Z0-9_]*/,

    prelude_identifier: _ => /\$[a-zA-Z_][a-zA-Z0-9_]*/,

    self: _ => 'self',

    boolean: _ => choice('true', 'false'),

    integer: _ => token(choice(
      /0x[0-9a-fA-F](_?[0-9a-fA-F])*/,
      /0o[0-7](_?[0-7])*/,
      /0b[01](_?[01])*/,
      /[0-9](_?[0-9])*/,
    )),

    float: _ => {
      const digits = /[0-9](_?[0-9])*/.source;
      const exponent = `[eE][+-]?${digits}`;

      return token(choice(
        new RegExp(`${digits}\\.${digits}(${exponent})?`),
        new RegExp(`${digits}${exponent}`),
      ));
    },

    character: _ => token(seq(
      '\'',
      choice(
        /[^'\\\n]/,
        /\\[ntr0\\'"]/,
        /\\u\{[0-9a-fA-F]{1,6}\}/,
      ),
      '\'',
    )),

    string: $ => seq(
      '"',
      repeat(choice(
        alias($._string_content, $.string_content),
        $.escape_sequence,
        $.interpolation,
      )),
      token.immediate('"'),
    ),

    multiline_string: $ => seq('|"', repeat($.multiline_line), '|"'),

    multiline_line: $ => seq(
      '|',
      repeat(choice(
        alias($._multiline_content, $.string_content),
        $.escape_sequence,
        $.interpolation,
      )),
    ),

    escape_sequence: _ => token.immediate(choice(
      /\\[ntr0\\'"{}]/,
      /\\u\{[0-9a-fA-F]{1,6}\}/,
    )),

    interpolation: $ => seq('{', $._expression, '}'),

    line_comment: _ => token(seq('//', /[^\n]*/)),
  },
});
