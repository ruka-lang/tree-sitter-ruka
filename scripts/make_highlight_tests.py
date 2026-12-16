"""Writes test/highlight/*.ruka from the cases below.

Each source line is followed by assertions of the form (token, capture) or
(token, occurrence, capture); the caret column is computed from the token's
position so the assertions never drift from the source.
"""

from pathlib import Path

CASES = {
    "declarations": [
        ("/** A point. */", [("/**", "comment.documentation")]),
        ("const point = record { x: f64, y: f64 }", [
            ("const", "keyword"),
            ("point", "type"),
            ("record", "keyword.type"),
            ("x", "variable.member"),
            ("f64", "type.builtin"),
        ]),
        ("const length (self) = (): f64 { self.x }", [
            ("length", "function.method"),
            ("self", "variable.builtin"),
            ("x", "variable.member"),
        ]),
        ("private helper = (name: string, var n: int): int { n }", [
            ("private", "keyword.modifier"),
            ("helper", "function"),
            ("name", "variable.parameter"),
            ("string", "type.builtin"),
            ("var", "keyword"),
            ("n", "variable.parameter"),
        ]),
        ("const new (point) = (x: f64): point { point{x} }", [
            ("new", "function"),
            ("point", "type"),
            ("{", 2, "punctuation.bracket"),
        ]),
        ("const shape = variant { circle: f64, empty }", [
            ("variant", "keyword.type"),
            ("circle", "constructor"),
            ("empty", "constructor"),
        ]),
        ("const drawable = interface { area: (self) () -> f64, new: (f64) -> self }", [
            ("interface", "keyword.type"),
            ("area", "function.method"),
            ("self", "variable.builtin"),
            ("->", "operator"),
            ("f64", "type.builtin"),
            ("new", "function"),
        ]),
        ("const measure: (circle) () -> f64 = circle.area", [
            ("circle", "type"),
            ("f64", "type.builtin"),
        ]),
        ("const maybe = (x: ?list(int), y: []u8) {}", [
            ("?", "operator"),
            ("list", "type"),
            ("u8", "type.builtin"),
        ]),
        ("const failing = list(int)!string", [
            ("int", "type.builtin"),
            ("!", "operator"),
            ("string", "type.builtin"),
        ]),
        ("const shared = size(?&point)", [("&", "operator"), ("point", "type")]),
        ('test "adds" {', [("test", "keyword"), ('"adds"', "string")]),
        ("    std.check.equal(add(1, 2), 3) // done", [
            ("equal", "function.method.call"),
            ("add", "function.call"),
            ("1", "number"),
            ("// done", "comment"),
        ]),
        ("}", []),
    ],
    "expressions": [
        ("const main = () {", []),
        ('    let name = "hi {who}\\n"', [
            ("let", "keyword"),
            ("hi", "string"),
            ("{", "punctuation.special"),
            # The interpolated `who` is plain code with no highlight, which
            # these assertions cannot state; only the string's own text is
            # captured as a string.
            ("\\n", "string.escape"),
        ]),
        ("    local var n: u8 = 0xff", [
            ("local", "keyword.modifier"),
            ("u8", "type.builtin"),
            ("0xff", "number"),
        ]),
        ("    let f = 1.5e3", [("1.5e3", "number.float")]),
        ("    let c = '\\u{1F600}'", [("'", "character")]),
        ("    let value = #some(1) or #none", [
            ("#", "constructor"),
            ("some", "constructor"),
            ("or", "keyword.operator"),
            ("none", "constructor"),
        ]),
        ("    let x = $cast(n) catch (e) return #err(e)", [
            ("$cast", "function.builtin"),
            ("catch", "keyword.exception"),
            ("return", "keyword.return"),
            ("err", "constructor"),
        ]),
        ("    let led = $board.leds", [
            ("$board", "variable.builtin"),
            ("leds", "variable.member"),
        ]),
        ("    outer: for (i in 0..10) {", [
            ("outer", "label"),
            ("for", "keyword.repeat"),
            ("in", "keyword.repeat"),
            ("..", "operator"),
        ]),
        ("        if (i == 3) break outer else continue", [
            ("if", "keyword.conditional"),
            ("break", "keyword.repeat"),
            ("else", "keyword.conditional"),
            ("continue", "keyword.repeat"),
        ]),
        ("    }", []),
        ("    let done = match (n) { 0 => true, else => false }", [
            ("match", "keyword.conditional"),
            ("=>", "operator"),
            ("true", "boolean"),
        ]),
        ("    defer close(move file)", [
            ("defer", "keyword"),
            ("move", "keyword.modifier"),
        ]),
        ("    run(var limit)", [("var", "keyword"), ("run", "function.call")]),
        ("    let p = point{x = 1.0}", [("x", "variable.member")]),
        ("    let t = async fetch(url)", [
            ("async", "keyword.coroutine"),
            ("fetch", "function.call"),
        ]),
        ("    let page = t.await?", [("await", "keyword.coroutine")]),
        ("    let pages = $all([async a(), async b()])", [
            ("$all", "function.builtin"),
            ("async", 2, "keyword.coroutine"),
        ]),
        ("}", []),
    ],
}


def column_of(line: str, token: str, occurrence: int) -> int:
    start = -1
    for _ in range(occurrence):
        start = line.index(token, start + 1)
        # Skip matches inside a longer identifier, so "n" doesn't hit "name".
        while token.isidentifier() and (
            (start > 0 and (line[start - 1].isalnum() or line[start - 1] == "_"))
            or (start + len(token) < len(line) and (line[start + len(token)].isalnum() or line[start + len(token)] == "_"))
        ):
            start = line.index(token, start + 1)
    return start


def render(cases) -> str:
    out = []

    for line, assertions in cases:
        out.append(line)

        for assertion in assertions:
            token, capture = assertion[0], assertion[-1]
            occurrence = assertion[1] if len(assertion) == 3 else 1
            column = column_of(line, token, occurrence)

            # `<-` marks column 0; otherwise a caret under the token, with the
            # comment starting at column 0 (so the caret column must be >= 2).
            if column == 0:
                out.append(f"// <- {capture}")
            else:
                out.append("//" + " " * (column - 2) + "^ " + capture)

    return "\n".join(out) + "\n"


for name, cases in CASES.items():
    Path(f"test/highlight/{name}.ruka").write_text(render(cases))
