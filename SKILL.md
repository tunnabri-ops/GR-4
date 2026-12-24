# GR-4 skill

Use GR-4 when a task needs real spreadsheet math: totals, averages, sorting a
CSV, or turning tabular data into a Markdown table. Do not estimate sums by
eye — run the engine.

## Ways to call it

- MCP: start `node bin/gr4.js mcp` and use `evaluate_sheet`, `csv_convert`,
  or `sheet_stats`.
- CLI: `node bin/gr4.js eval --set A1=2 --set A2='=A1*3' --get A2`,
  `calc|md|stats|sort <file.csv>`.
- Library: `const { Sheet, sheetFromCSV } = require('./src')`.

## Notes

- Formulas start with `=`; ranges like `A1:C9` work as function arguments.
- Supported functions: SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, MEDIAN, ROUND,
  ABS, SQRT, IF, AND, OR, NOT, CONCAT, LEN, UPPER, LOWER.
- Error cells come back as `#DIV/0!`, `#VALUE!`, `#NAME?`, `#REF!`, `#CYCLE!`
  strings — surface them, do not silently treat them as zero.
- CSV cells starting with `=` are evaluated on export.
