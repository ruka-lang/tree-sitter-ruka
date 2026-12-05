/**
 * @file Tree-sitter grammar for the Ruka programming language
 * @license MIT, Apache-2.0
 *
 * Follows ../ruka/docs/grammar.md. The grammar is built for editor
 * highlighting, so it is more lenient than the spec in a few places:
 *
 * - Patterns in `if`/`while` conditions, `for` headers, and `match` arms are
 *   parsed as expressions. Every pattern form there (`some(x)`, `.{a, b}`,
 *   `'a' or 'e'`, `x as y`, open ranges) is also expression syntax, which
 *   avoids a pattern/expression ambiguity the parser can't settle early.
 * - Trailing functions (`xs.map() (x) => …`) parse as a call followed by a
 *   function expression, which highlights identically.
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

/**
 * Items separated by commas or newlines. Newlines are whitespace to the
 * parser, so a comma is simply optional after each item.
 * @param {RuleOrLiteral} rule
 */
function memberList(rule) {
  return repeat(seq(rule, optional(',')));
}

module.exports = grammar({
  name: 'ruka',

  externals: $ => [
    $.block_comment,
    $.doc_comment,
    $._string_content,
    $._multiline_content,
    // Never produced; valid only during error recovery, when the scanner
    // should stay out of the way.
    $._error_sentinel,
  ],

  extras: $ => [/\s/, $.line_comment, $.block_comment, $.doc_comment],

  word: $ => $.identifier,

  conflicts: $ => [
    [$.parameter, $._expression],
    [$.function_expression],
    [$.call_expression],
    [$.interface_method, $._type_name],
  ],

  rules: {
    source_file: $ => repeat(choice($.declaration, $.test_declaration)),

    // ---------------------------------------------------------------------
    // Declarations
    // ---------------------------------------------------------------------

    declaration: $ => seq(
      choice('const', 'private', 'override'),
      choice(
        seq(field('name', $.identifier), optional(field('receiver', $.receiver))),
        field('pattern', $.destructure_pattern),
      ),
      optional(seq(':', field('type', $._type))),
      '=',
      field('value', $._expression),
    ),

    receiver: $ => seq(
      '(',
      choice(
        seq(
          optional(choice('var', 'move')),
          $.self,
          optional(seq(':', field('type', $._type))),
        ),
        field('type', $._type),
      ),
      ')',
    ),

    test_declaration: $ => seq(
      'test',
      field('name', $.string),
      field('body', $.block),
    ),

    _declaration_pattern: $ => choice($.identifier, $.destructure_pattern),

    destructure_pattern: $ => seq(
      '.{',
      memberList(choice(
        seq(optional(choice('var', 'local')), $.identifier),
        $.as_pattern,
        $.destructure_pattern,
      )),
      '}',
    ),

    as_pattern: $ => seq(
      choice($.identifier, $.destructure_pattern),
      'as',
      $._declaration_pattern,
    ),

    // ---------------------------------------------------------------------
    // Statements
    // ---------------------------------------------------------------------

    block: $ => seq('{', repeat($._statement), '}'),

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

    defer_statement: $ => seq('defer', $._expression),

    errdefer_statement: $ => seq(
      'errdefer',
      optional(seq(field('error', $.identifier), '=>')),
      $._expression,
    ),

    // `=> expr` or a block. An arrow body may also hold a single assignment.
    _body: $ => choice(
      seq('=>', choice($._expression, $.assignment)),
      $.block,
    ),

    // `if`, `while`, and `for` close their head with `)`, so their branches
    // need no marker. A block is itself an expression. The rule that one
    // if/else chain uses only blocks or only expressions is left to the
    // compiler; the parser accepts both.
    _branch: $ => choice($._expression, $.assignment),

    // ---------------------------------------------------------------------
    // Expressions
    // ---------------------------------------------------------------------

    _expression: $ => choice(
      $.identifier,
      $.self,
      $.builtin_identifier,
      $.integer,
      $.float,
      $.boolean,
      $.character,
      $.string,
      $.multiline_string,
      $.data_literal,
      $.typed_literal,
      $.function_expression,
      $.block,
      $.if_expression,
      $.match_expression,
      $.select_expression,
      $.while_expression,
      $.for_expression,
      $.return_expression,
      $.break_expression,
      $.continue_expression,
      $.record_type,
      $.variant_type,
      $.interface_type,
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

    parenthesized_expression: $ => seq('(', $._expression, ')'),

    unary_expression: $ => prec(PREC.unary, seq(choice('not', '-'), $._expression)),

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

    // Either end may be left open, as in patterns (`..0`, `100..`).
    range_expression: $ => {
      const operator = choice('..', '..=');

      return choice(
        prec.left(PREC.range, seq($._expression, operator, $._expression)),
        prec.left(PREC.range, seq(operator, $._expression)),
        prec.left(PREC.range, seq($._expression, operator)),
      );
    },

    catch_expression: $ => prec.right(PREC.or, seq(
      field('value', $._expression),
      'catch',
      optional(field('error', $.identifier)),
      field('body', $._body),
    )),

    // A trailing function follows the argument list. A call followed by a
    // block on the next line could also be two statements, so the trailing
    // block is preferred only when both readings parse.
    call_expression: $ => prec(PREC.postfix, seq(
      field('function', $._expression),
      field('arguments', $.arguments),
      optional(field('trailing', choice(
        $.function_expression,
        prec.dynamic(1, $.block),
      ))),
    )),

    arguments: $ => seq('(', commaSep($._argument), ')'),

    _argument: $ => choice(
      $.named_argument,
      seq(optional(choice('var', 'move')), $._expression),
    ),

    named_argument: $ => seq(
      field('name', $.identifier),
      '=',
      field('value', $._expression),
    ),

    field_expression: $ => prec(PREC.postfix, seq(
      field('value', $._expression),
      '.',
      field('field', $.identifier),
    )),

    // `await` is a keyword, so `.await` never lexes as a field name.
    await_expression: $ => prec(PREC.postfix, seq($._expression, '.', 'await')),

    index_expression: $ => prec(PREC.postfix, seq(
      field('value', $._expression),
      '[',
      field('index', $._expression),
      ']',
    )),

    try_expression: $ => prec(PREC.postfix, seq($._expression, '?')),

    unwrap_expression: $ => prec(PREC.postfix, seq($._expression, '!')),

    typed_literal: $ => prec(PREC.postfix, seq(
      field('type', choice($._expression, $.array_type)),
      field('value', $.data_literal),
    )),

    data_literal: $ => seq(
      '.{',
      memberList(choice(
        $.field_initializer,
        seq(optional(choice('var', 'local')), $._expression),
      )),
      '}',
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
      field('body', $._body),
    )),

    parameters: $ => seq('(', commaSep($.parameter), ')'),

    parameter: $ => seq(
      optional('~'),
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
      repeat($.match_arm),
      '}',
    ),

    match_arm: $ => prec.right(choice(
      seq(
        field('pattern', $._expression),
        optional(seq('if', field('guard', $._expression))),
        field('body', $._body),
      ),
      seq('else', field('body', $._body)),
    )),

    select_expression: $ => seq(
      'select',
      '{',
      repeat($.select_arm),
      '}',
    ),

    select_arm: $ => prec.right(choice(
      seq(
        optional(seq(field('pattern', $._expression), '=')),
        field('task', $._expression),
        field('body', $._body),
      ),
      seq('else', field('body', $._body)),
    )),

    return_expression: $ => prec.right(seq('return', optional($._expression))),

    break_expression: $ => prec.right(seq('break', optional($._expression))),

    continue_expression: _ => 'continue',

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    _type: $ => choice(
      $._type_name,
      $.scoped_type,
      $.generic_type,
      $.option_type,
      $.result_type,
      $.array_type,
      $.function_type,
      $.record_type,
      $.variant_type,
      $.interface_type,
      $.constraint_type,
    ),

    _type_name: $ => alias($.identifier, $.type_identifier),

    scoped_type: $ => seq($.identifier, '.', $._type_name),

    generic_type: $ => prec(TYPE_PREC.generic, seq(
      choice($._type_name, $.scoped_type),
      $.type_arguments,
    )),

    type_arguments: $ => seq('(', commaSep($._type), ')'),

    option_type: $ => prec(TYPE_PREC.prefix, seq('?', $._type)),

    result_type: $ => choice(
      prec(TYPE_PREC.prefix, seq('!', $._type)),
      prec.left(TYPE_PREC.result, seq($._type, '!', $._type)),
    ),

    array_type: $ => prec.right(TYPE_PREC.prefix, seq(
      '[',
      optional(choice('..', field('size', $._expression))),
      ']',
      optional(field('element', $._type)),
    )),

    function_type: $ => prec.right(seq(
      '(',
      commaSep(choice($._type, $.named_type_parameter)),
      ')',
      '->',
      field('return_type', $._type),
    )),

    named_type_parameter: $ => seq(
      '~',
      field('name', $.identifier),
      ':',
      field('type', $._type),
    ),

    constraint_type: $ => prec.left(TYPE_PREC.constraint, seq($._type, 'and', $._type)),

    record_type: $ => seq('record', '{', memberList($.record_field), '}'),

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
      memberList($.variant_tag),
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
      memberList(choice($.interface_method, $._type)),
      '}',
    ),

    interface_method: $ => seq(
      field('name', $.identifier),
      '(',
      optional(choice('var', 'move')),
      $.self,
      ')',
      ':',
      field('type', $.function_type),
    ),

    // ---------------------------------------------------------------------
    // Literals and names
    // ---------------------------------------------------------------------

    identifier: _ => /[a-zA-Z_][a-zA-Z0-9_]*/,

    builtin_identifier: _ => /@[a-zA-Z_][a-zA-Z0-9_]*/,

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
