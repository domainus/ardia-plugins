import { appendFileSync, readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { extname, join, relative, resolve } from "path";
import ts from "typescript";

export interface FunctionMetric {
  file: string;
  name: string;
  line: number;
  cyclomatic: number;
  maxDepth: number;
  lines: number;
}

export interface ComplexityReport {
  maxAllowed: number;
  warnThreshold: number;
  maxDepthAllowed: number;
  totalFunctions: number;
  averageCyclomatic: number;
  maxCyclomatic: number;
  violations: FunctionMetric[];
  warnings: FunctionMetric[];
  functions: FunctionMetric[];
}

const DEFAULT_MAX_CYCLOMATIC = Number(process.env.MAX_CYCLOMATIC || "12");
const DEFAULT_WARN_CYCLOMATIC = Number(process.env.WARN_CYCLOMATIC || "9");
const DEFAULT_MAX_DEPTH = Number(process.env.MAX_DEPTH || "4");

const BRANCH_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.ConditionalExpression,
  ts.SyntaxKind.CatchClause,
]);

const NESTING_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.SwitchStatement,
  ts.SyntaxKind.TryStatement,
]);

const LOGICAL_OPS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

function isFunctionLike(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

function getFunctionName(node: ts.FunctionLikeDeclaration, sf: ts.SourceFile): string {
  if (node.name && ts.isIdentifier(node.name)) return node.name.text;
  const parent = node.parent;
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return parent.name.text;
  }
  if (ts.isPropertyAssignment(parent) && ts.isIdentifier(parent.name)) {
    return parent.name.text;
  }
  const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  return `<anonymous:${line}>`;
}

function measureFunctionBody(fn: ts.FunctionLikeDeclaration): { cyclomatic: number; maxDepth: number } {
  let cyclomatic = 1;
  let maxDepth = 0;

  function visit(node: ts.Node, depth: number): void {
    // Do not fold nested function complexity into the outer function
    if (node !== fn && isFunctionLike(node)) return;

    if (BRANCH_KINDS.has(node.kind)) {
      cyclomatic += 1;
    } else if (ts.isCaseClause(node)) {
      cyclomatic += 1;
    } else if (ts.isBinaryExpression(node) && LOGICAL_OPS.has(node.operatorToken.kind)) {
      cyclomatic += 1;
    }

    const isElseIf =
      ts.isIfStatement(node) &&
      ts.isIfStatement(node.parent) &&
      node.parent.elseStatement === node;
    const nextDepth = NESTING_KINDS.has(node.kind) && !isElseIf ? depth + 1 : depth;
    if (nextDepth > maxDepth) maxDepth = nextDepth;

    ts.forEachChild(node, (child) => visit(child, nextDepth));
  }

  if (fn.body) visit(fn.body, 0);
  return { cyclomatic, maxDepth };
}

export function analyzeFile(filePath: string, rootDir: string): FunctionMetric[] {
  const sourceText = readFileSync(filePath, "utf8");
  const scriptKind = extname(filePath) === ".tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.ES2022, true, scriptKind);
  const relPath = relative(rootDir, filePath).replaceAll("\\", "/");
  const metrics: FunctionMetric[] = [];

  function walk(node: ts.Node): void {
    if (isFunctionLike(node) && node.body) {
      const startLine = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      const endLine = sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
      const { cyclomatic, maxDepth } = measureFunctionBody(node);
      const name = getFunctionName(node, sf);
      // Skip tiny 1-line trivial callbacks unless they have branching
      if (!name.startsWith("<anonymous:") || cyclomatic > 2) {
        metrics.push({
          file: relPath,
          name,
          line: startLine,
          cyclomatic,
          maxDepth,
          lines: endLine - startLine + 1,
        });
      }
    }
    ts.forEachChild(node, walk);
  }

  walk(sf);
  return metrics;
}

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out.sort();
}

export function runComplexityAnalysis(
  rootDir: string,
  maxAllowed = DEFAULT_MAX_CYCLOMATIC,
  warnThreshold = DEFAULT_WARN_CYCLOMATIC,
  maxDepthAllowed = DEFAULT_MAX_DEPTH,
): ComplexityReport {
  const files = [
    ...collectSourceFiles(join(rootDir, "plugins")),
    ...collectSourceFiles(join(rootDir, "scripts")),
  ];

  const functions = files
    .flatMap((file) => analyzeFile(file, rootDir))
    .sort((a, b) => b.cyclomatic - a.cyclomatic || b.maxDepth - a.maxDepth);

  const total = functions.reduce((acc, f) => acc + f.cyclomatic, 0);
  const violations = functions.filter(
    (f) => f.cyclomatic > maxAllowed || f.maxDepth > maxDepthAllowed,
  );
  const warnings = functions.filter(
    (f) =>
      f.cyclomatic >= warnThreshold &&
      f.cyclomatic <= maxAllowed &&
      f.maxDepth <= maxDepthAllowed,
  );

  return {
    maxAllowed,
    warnThreshold,
    maxDepthAllowed,
    totalFunctions: functions.length,
    averageCyclomatic: functions.length > 0 ? Number((total / functions.length).toFixed(2)) : 0,
    maxCyclomatic: functions[0]?.cyclomatic ?? 0,
    violations,
    warnings,
    functions,
  };
}

export function renderMarkdownReport(report: ComplexityReport): string {
  const status = report.violations.length === 0 ? "✅ PASSED" : "❌ FAILED";
  const lines = [
    `## Cyclomatic Complexity Report — ${status}`,
    "",
    `| Metric | Value | Threshold |`,
    `| --- | ---: | ---: |`,
    `| Functions analyzed | ${report.totalFunctions} | — |`,
    `| Average cyclomatic complexity | ${report.averageCyclomatic} | — |`,
    `| Max cyclomatic complexity | ${report.maxCyclomatic} | ≤ ${report.maxAllowed} |`,
    `| Max nesting depth | ${Math.max(0, ...report.functions.map((f) => f.maxDepth))} | ≤ ${report.maxDepthAllowed} |`,
    `| Violations | ${report.violations.length} | 0 |`,
    `| Warnings (≥ ${report.warnThreshold}) | ${report.warnings.length} | — |`,
    "",
    "### Top Functions by Cyclomatic Complexity",
    "",
    "| Status | Function | File | CC | Max Depth | Lines |",
    "| :---: | --- | --- | ---: | ---: | ---: |",
  ];

  for (const fn of report.functions.slice(0, 15)) {
    const icon =
      fn.cyclomatic > report.maxAllowed || fn.maxDepth > report.maxDepthAllowed
        ? "❌"
        : fn.cyclomatic >= report.warnThreshold
          ? "⚠️"
          : "✅";
    lines.push(
      `| ${icon} | \`${fn.name}\` | \`${fn.file}:${fn.line}\` | ${fn.cyclomatic} | ${fn.maxDepth} | ${fn.lines} |`,
    );
  }

  return lines.join("\n") + "\n";
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const report = runComplexityAnalysis(root);
  const md = renderMarkdownReport(report);

  console.log(md);

  if (process.argv.includes("--json")) {
    writeFileSync(join(root, "complexity-report.json"), JSON.stringify(report, null, 2));
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  }

  if (report.violations.length > 0) {
    console.error(
      `❌ Complexity gate failed: ${report.violations.length} function(s) exceeded limits (CC ≤ ${report.maxAllowed}, depth ≤ ${report.maxDepthAllowed}).`,
    );
    process.exit(1);
  }
}
