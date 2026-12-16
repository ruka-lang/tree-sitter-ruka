// External scanner for Ruka.
//
// Handles the two lexical forms a regular token can't express:
//
// - Block comments nest (`/* a /* b */ c */`), which needs a depth counter.
//   `/** … */` and `/*! … */` are doc comments.
// - String content. Comments are extras and so are valid at every token
//   boundary, including just inside a string; scanning string content here
//   lets the scanner know it is in a string and not read `"/* x"` as a comment.
// - The `{` of a typed literal (`point {x = 1.0}`). It must be on the same
//   line as its type prefix: newlines separate statements but are whitespace
//   to the parser, so a literal that starts the next statement would
//   otherwise attach to the expression above it.
// - A zero-width marker before a `(` or `[` on the same line, for the same
//   reason: a call's `(` and an index's `[` must not start a line.
// - A zero-width marker after `return`, `break`, or `continue` when what
//   follows on the same line can begin a value, so that the statement on the
//   next line is not taken for the value.
// - A zero-width marker after a `!` when an error type follows on the same line
//   (`int!string`), and not what goes on after an unwrap.
// - A zero-width marker after the `]` of an array type, when its item type follows
//   (`[]u8`), so that `[]` at the end of a line is an array that holds nothing.
// - A `-` that is first on its line and attached to what follows (`-total`).
//   It is a negation that starts a statement. With a space after it, a `-`
//   that starts a line is a subtraction from the line above.

#include "tree_sitter/parser.h"

#include <wctype.h>

enum TokenType {
    BLOCK_COMMENT,
    DOC_COMMENT,
    STRING_CONTENT,
    MULTILINE_CONTENT,
    SAME_LINE_BRACE,
    LINE_START_MINUS,
    SAME_LINE,
    SAME_LINE_VALUE,
    ERROR_TYPE,
    ITEM_TYPE,
    ERROR_SENTINEL,
};

void *tree_sitter_ruka_external_scanner_create(void) { return NULL; }

void tree_sitter_ruka_external_scanner_destroy(void *payload) { (void)payload; }

unsigned tree_sitter_ruka_external_scanner_serialize(void *payload, char *buffer) {
    (void)payload;
    (void)buffer;
    return 0;
}

void tree_sitter_ruka_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
    (void)payload;
    (void)buffer;
    (void)length;
}

static void advance(TSLexer *lexer) { lexer->advance(lexer, false); }

static void skip(TSLexer *lexer) { lexer->advance(lexer, true); }

// Consumes string text up to the next escape, interpolation brace, or line
// end. Ordinary strings also stop at the closing quote; multiline lines may
// contain quotes.
static bool scan_string_content(TSLexer *lexer, bool stops_at_quote, enum TokenType symbol) {
    bool consumed_any = false;

    while (!lexer->eof(lexer)) {
        int32_t next = lexer->lookahead;

        bool ends_content = next == '\\' || next == '{' || next == '}' || next == '\n';
        if (ends_content || (stops_at_quote && next == '"')) break;

        advance(lexer);
        consumed_any = true;
    }

    lexer->result_symbol = symbol;
    return consumed_any;
}

static bool scan_block_comment(TSLexer *lexer, const bool *valid_symbols) {
    while (iswspace(lexer->lookahead)) skip(lexer);

    if (lexer->lookahead != '/') return false;
    advance(lexer);
    if (lexer->lookahead != '*') return false;
    advance(lexer);

    bool is_doc = false;

    if (lexer->lookahead == '!') {
        is_doc = true;
    } else if (lexer->lookahead == '*') {
        advance(lexer);

        // `/**/` is an empty plain comment, not the start of a doc comment.
        if (lexer->lookahead == '/') {
            advance(lexer);
            lexer->result_symbol = BLOCK_COMMENT;
            return valid_symbols[BLOCK_COMMENT];
        }

        is_doc = true;
    }

    unsigned depth = 1;

    while (depth > 0 && !lexer->eof(lexer)) {
        if (lexer->lookahead == '/') {
            advance(lexer);
            if (lexer->lookahead == '*') {
                advance(lexer);
                depth++;
            }
        } else if (lexer->lookahead == '*') {
            advance(lexer);
            if (lexer->lookahead == '/') {
                advance(lexer);
                depth--;
            }
        } else {
            advance(lexer);
        }
    }

    enum TokenType symbol = is_doc ? DOC_COMMENT : BLOCK_COMMENT;
    lexer->result_symbol = symbol;
    return valid_symbols[symbol];
}

// Whether what follows on this line can begin a value. Nothing is consumed:
// the marker is zero-width, so the characters looked at are read again.
static bool scan_same_line_value(TSLexer *lexer) {
    while (lexer->lookahead == ' ' || lexer->lookahead == '\t') skip(lexer);

    lexer->mark_end(lexer);
    lexer->result_symbol = SAME_LINE_VALUE;

    int32_t next = lexer->lookahead;

    if (lexer->eof(lexer) || next == '\n' || next == '\r') return false;
    if (next == '}' || next == ')' || next == ']' || next == ',') return false;

    // A comment ends the line as far as the value is concerned.
    if (next == '/') {
        advance(lexer);

        return lexer->lookahead != '/' && lexer->lookahead != '*';
    }

    // `if (done) return else wait()`: the `else` belongs to the `if`.
    const char *word = "else";

    for (unsigned index = 0; word[index] != 0; index++) {
        if (lexer->lookahead != (int32_t)word[index]) return true;

        advance(lexer);
    }

    return iswalnum(lexer->lookahead) || lexer->lookahead == '_';
}

static bool starts_name(int32_t found) { return iswalpha(found) || found == '_' || found == '$'; }

static bool is_same_word(const char *left, const char *right) {
    while (*left != 0 && *left == *right) {
        left++;
        right++;
    }

    return *left == *right;
}

// Whether the word that comes next goes on after an unwrap, as in `x! or y`, and
// so is not the name of a type.
static bool scan_continuing_word(TSLexer *lexer) {
    static const char *const words[] = {"and", "as", "catch", "else", "for", "if", "in", "or"};

    char word[8] = {0};
    unsigned length = 0;

    while (iswalnum(lexer->lookahead) || lexer->lookahead == '_') {
        if (length == sizeof(word) - 1) return false;

        word[length++] = (char)lexer->lookahead;
        advance(lexer);
    }

    for (unsigned index = 0; index < sizeof(words) / sizeof(words[0]); index++) {
        if (is_same_word(word, words[index])) return true;
    }

    return false;
}

// After a `!`, at something on the same line that only an error type starts with, or
// that an error type and the rest of a value both could. Nothing is consumed. The ones
// that could be either are told apart by how they are written: a mark touches its
// type, as in `int!&point`, and brackets have their item type after them.
static bool scan_error_type(TSLexer *lexer, const bool *valid_symbols) {
    lexer->mark_end(lexer);
    lexer->result_symbol = ERROR_TYPE;

    if (starts_name(lexer->lookahead)) return !scan_continuing_word(lexer);

    if (lexer->lookahead != '[') {
        advance(lexer);

        return starts_name(lexer->lookahead) || lexer->lookahead == '[';
    }

    unsigned depth = 0;

    do {
        if (lexer->lookahead == '[') depth++;
        if (lexer->lookahead == ']') depth--;

        advance(lexer);
    } while (depth > 0 && lexer->lookahead != '\n' && !lexer->eof(lexer));

    if (starts_name(lexer->lookahead) || lexer->lookahead == '&') return true;

    lexer->result_symbol = SAME_LINE;

    return valid_symbols[SAME_LINE];
}

// After the `]` of brackets that may be an array's type or an array, when the type of its
// items touches it. Nothing is consumed. Brackets that touch it are of an inner array's
// type when that has its item type after it, as in `[2][3]int`, and an index otherwise.
static bool scan_item_type(TSLexer *lexer, const bool *valid_symbols) {
    lexer->mark_end(lexer);
    lexer->result_symbol = ITEM_TYPE;

    unsigned depth = 0;
    int32_t next = lexer->lookahead;

    if (next != '[') return starts_name(next) || next == '?' || next == '&' || next == '!' || next == '(';

    while (depth > 0 || lexer->lookahead == '[') {
        if (lexer->lookahead == '\n' || lexer->eof(lexer)) break;
        if (lexer->lookahead == '[') depth++;
        if (lexer->lookahead == ']') depth--;

        advance(lexer);
    }

    next = lexer->lookahead;

    if (depth == 0 && (starts_name(next) || next == '?' || next == '&' || next == '!' || next == '(')) return true;

    lexer->result_symbol = SAME_LINE;

    return valid_symbols[SAME_LINE];
}

bool tree_sitter_ruka_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
    (void)payload;

    if (valid_symbols[ERROR_SENTINEL]) return false;

    if (valid_symbols[STRING_CONTENT]) {
        return scan_string_content(lexer, true, STRING_CONTENT);
    }

    if (valid_symbols[MULTILINE_CONTENT]) {
        return scan_string_content(lexer, false, MULTILINE_CONTENT);
    }

    if (valid_symbols[ITEM_TYPE]) {
        int32_t next = lexer->lookahead;

        if (starts_name(next) || next == '?' || next == '&' || next == '!' || next == '(' || next == '[') {
            return scan_item_type(lexer, valid_symbols);
        }
    }

    if (valid_symbols[SAME_LINE_VALUE]) {
        if (scan_same_line_value(lexer)) return true;

        // Whatever comes next is then an ordinary token for the parser's own lexer.
        return false;
    }

    if (valid_symbols[ERROR_TYPE]) {
        while (lexer->lookahead == ' ' || lexer->lookahead == '\t') skip(lexer);

        int32_t next = lexer->lookahead;

        if (starts_name(next) || next == '?' || next == '&' || next == '[') {
            return scan_error_type(lexer, valid_symbols);
        }
    }

    if (valid_symbols[SAME_LINE_BRACE] || valid_symbols[SAME_LINE]) {
        while (lexer->lookahead == ' ' || lexer->lookahead == '\t') skip(lexer);

        if (valid_symbols[SAME_LINE_BRACE] && lexer->lookahead == '{') {
            advance(lexer);
            lexer->result_symbol = SAME_LINE_BRACE;
            return true;
        }

        if (valid_symbols[SAME_LINE] && (lexer->lookahead == '(' || lexer->lookahead == '[')) {
            lexer->mark_end(lexer);
            lexer->result_symbol = SAME_LINE;
            return true;
        }
    }

    if (valid_symbols[LINE_START_MINUS]) {
        bool crossed_line = false;

        while (iswspace(lexer->lookahead)) {
            if (lexer->lookahead == '\n') crossed_line = true;
            skip(lexer);
        }

        if (crossed_line && lexer->lookahead == '-') {
            advance(lexer);
            lexer->mark_end(lexer);

            // `->`, `-%`, and a `-` with a space after it are not negations.
            int32_t next = lexer->lookahead;
            bool is_attached = !iswspace(next) && next != '>' && next != '%' && !lexer->eof(lexer);

            lexer->result_symbol = LINE_START_MINUS;
            return is_attached;
        }
    }

    if (valid_symbols[BLOCK_COMMENT] || valid_symbols[DOC_COMMENT]) {
        return scan_block_comment(lexer, valid_symbols);
    }

    return false;
}
