# GR-4

A minimal spreadsheet that lives in one folder: a formula engine, a CLI, a
local web studio and an MCP server for AI agents. Zero dependencies — if you
have Node.js 18 or newer, it runs.

Inspired by [taylorotwell/tables](https://github.com/taylorotwell/tables), a
native minimal spreadsheet app. GR-4 takes the same "small, calm spreadsheet"
idea to the terminal, the browser and AI agents, with original code.

## Quick start

```sh
node bin/gr4.js eval --set A1=2 --set A2='=A1*3' --get A2   # 6
node bin/gr4.js calc examples/budget.csv                     # computed CSV
node bin/gr4.js md examples/budget.csv                       # Markdown table
node bin/gr4.js stats examples/budget.csv                    # JSON statistics
node bin/gr4.js sort examples/budget.csv --by D --desc       # sorted CSV
node bin/gr4.js serve                                        # web studio on 127.0.0.1:4174
node bin/gr4.js mcp                                          # MCP stdio server
```

Or use it as a library:

```js
const { Sheet, sheetFromCSV } = require('./src');
const sheet = Sheet.fromJSON({ cells: { A1: '10', A2: '20', B1: '=SUM(A1:A2)' } });
sheet.display('B1'); // "30"
```

## Formulas

Cells hold numbers, text, or formulas starting with `=`.

- Arithmetic: `+ - * / % ^`, parentheses, unary minus — `=(A1+B1)*2`, `=2^10`
- Comparisons: `= <> < > <= >=` — `=A1>10`
- References and ranges: `B2`, `$B$2`, `A1:C9` (ranges work as function arguments)
- Functions: `SUM`, `AVERAGE`/`AVG`, `MIN`, `MAX`, `COUNT`, `COUNTA`, `MEDIAN`,
  `ROUND(x, digits)`, `ABS`, `SQRT`, `IF(cond, then, else)`, `AND`, `OR`,
  `NOT`, `CONCAT`, `LEN`, `UPPER`, `LOWER`
- Text literals use double quotes: `=IF(A1>10,"big","small")`
- Errors read like a real spreadsheet: `#DIV/0!`, `#VALUE!`, `#NAME?`,
  `#REF!`, and `#CYCLE!` for circular references (detected, never a hang)
- Empty cells count as `0` in arithmetic; text inside a range is ignored by
  `SUM`/`COUNT` and counted by `COUNTA`

## Web studio

`node bin/gr4.js serve` starts a local studio at `http://127.0.0.1:4174/`:
an editable grid with a formula bar, add row/column, a worked example, CSV
export and copy-as-Markdown. The sheet is saved in your browser's local
storage only; nothing leaves your machine. Computation runs through the same
engine as the CLI (`POST /api/compute`, `POST /api/convert`).

## MCP server

`node bin/gr4.js mcp` speaks MCP over stdio with three tools, so an AI agent
can do real spreadsheet math instead of guessing:

- `evaluate_sheet` — cells map in, computed display values and stats out
- `csv_convert` — CSV in (formulas evaluated), computed CSV / Markdown / JSON out
- `sheet_stats` — rows, columns, filled/formula/number/error counts, numeric sum

See [SKILL.md](SKILL.md) for agent-facing usage notes.

## CSV

Parsing follows RFC 4180 conventions: quoted fields, `""` escapes, commas and
newlines inside quotes, CRLF or LF. Formulas stored in a CSV cell (starting
with `=`) are evaluated on `calc`/`md` export — quote the cell if the formula
itself contains a comma, e.g. `"=ROUND(D5*0.05,2)"`, as in the example. Sorting keeps the header row
unless `--no-header` is passed, and sorts numerically when values are numbers.

## Tests

```sh
npm test
```

24 tests cover the formula parser, ranges, errors and cycles, CSV round-trips,
Markdown export, sorting, stats, the MCP tools, the CLI end to end, and the
web studio server (page + compute API).

## Honest limits

- One sheet per file/session — no multiple tabs, charts, formatting, or
  Excel `.xlsx` support. CSV and JSON are the interchange formats.
- The function set is the practical core listed above, not Excel's full
  catalogue; unknown functions return `#NAME?` rather than guessing.
- Dates are plain text/numbers; there is no date arithmetic.
- The studio is a local single-user page, not a collaborative editor.

## Licence

MIT — see [LICENSE](LICENSE).
