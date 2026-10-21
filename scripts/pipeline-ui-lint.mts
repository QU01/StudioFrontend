import { readFileSync } from "node:fs";
import ts from "typescript";
import { en } from "../src/lib/i18n/en";
import { es } from "../src/lib/i18n/es";

function stringLeaf(dictionary: unknown, path: string): boolean {
  let value = dictionary;
  for (const key of path.split(".")) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return false;
    value = (value as Record<string, unknown>)[key];
  }
  return typeof value === "string";
}

function attribute(attributes: ts.JsxAttributes, name: string) {
  return attributes.properties.find((item): item is ts.JsxAttribute => ts.isJsxAttribute(item) && item.name.getText() === name);
}

function hidden(attributes: ts.JsxAttributes): boolean {
  const init = attribute(attributes, "aria-hidden")?.initializer;
  return !!init && ((ts.isStringLiteral(init) && init.text === "true") ||
    (ts.isJsxExpression(init) && init.expression?.kind === ts.SyntaxKind.TrueKeyword));
}

function hasNameAttribute(attributes: ts.JsxAttributes): boolean {
  return ["aria-label", "aria-labelledby"].some(name => {
    const init = attribute(attributes, name)?.initializer;
    return !!init && ((ts.isStringLiteral(init) && !!init.text.trim()) ||
      (ts.isJsxExpression(init) && !!init.expression &&
        (!ts.isStringLiteral(init.expression) || !!init.expression.text.trim())));
  });
}

function hasContent(children: ts.NodeArray<ts.JsxChild>): boolean {
  return children.some(child => {
    if (ts.isJsxText(child)) return !!child.text.trim();
    if (ts.isJsxExpression(child)) return !!child.expression &&
      ![ts.SyntaxKind.NullKeyword, ts.SyntaxKind.FalseKeyword].includes(child.expression.kind) &&
      (!ts.isStringLiteral(child.expression) || !!child.expression.text.trim());
    if (ts.isJsxFragment(child)) return hasContent(child.children);
    // An icon alone does not name a button; nested text does.
    return ts.isJsxElement(child) && !hidden(child.openingElement.attributes) && hasContent(child.children);
  });
}

let findings = 0;
for (const file of process.argv.slice(2)) {
  if (!/\.tsx?$/.test(file)) continue;
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const report = (node: ts.Node, reason: string) => {
    console.error(`${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} ${reason}`);
    findings++;
  };
  function visit(node: ts.Node, ariaHidden = false) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "t") {
      const key = node.arguments[0];
      if (key && (ts.isStringLiteral(key) || ts.isNoSubstitutionTemplateLiteral(key))) {
        for (const [locale, dictionary] of [["en", en], ["es", es]] as const) {
          if (!stringLeaf(dictionary, key.text)) report(key, `missing string translation ${locale}: ${key.text}`);
        }
      }
    }
    let subtreeHidden = ariaHidden;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      subtreeHidden ||= hidden(opening.attributes);
      if (["button", "Button"].includes(opening.tagName.getText(source)) && !hasNameAttribute(opening.attributes) &&
        (!ts.isJsxElement(node) || !hasContent(node.children))) report(opening, "button without accessible name");
    }
    if (ts.isJsxText(node) && !subtreeHidden && /\p{L}/u.test(node.text)) report(node, "literal JSX text; use translated props or t()");
    ts.forEachChild(node, child => visit(child, subtreeHidden));
  }
  visit(source);
}
if (findings) process.exitCode = 1;
else console.log("pipeline-ui-lint: OK");
